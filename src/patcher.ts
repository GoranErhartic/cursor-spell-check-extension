import { promises as fs } from "node:fs";
import * as path from "node:path";
import { computeChecksum, setProductChecksum } from "./checksum";
import { atomicWrite } from "./fileOps";
import {
  CHECKSUMMED_FILE,
  CHECKSUM_KEY,
  PATCHED_FILES,
  PATCHES,
  PatternDriftError,
  applyPatch,
  isPatched,
} from "./patches";

export type FileState = "patched" | "unpatched" | "drifted";
export type OverallState = FileState;

export interface InstallInfo {
  version: string;
  commit: string;
}

export interface StatusReport {
  overall: OverallState;
  files: { id: string; file: string; state: FileState; detail?: string }[];
}

export interface PatchResult {
  changed: boolean;
  written: string[];
}

export interface Deps {
  /** Overridable for tests. */
  write: (file: string, data: string | Buffer) => Promise<void>;
}

const defaultDeps: Deps = { write: atomicWrite };
const PRODUCT_JSON = "product.json";

export async function readInstall(appRoot: string): Promise<InstallInfo> {
  const product = JSON.parse(await fs.readFile(path.join(appRoot, PRODUCT_JSON), "utf8")) as {
    version?: string;
    commit?: string;
  };
  if (!product.commit || !product.version) {
    throw new Error("product.json has no version/commit");
  }
  return { version: product.version, commit: product.commit };
}

export function backupDirFor(storageDir: string, commit: string): string {
  return path.join(storageDir, "backups", commit);
}

export async function getStatus(appRoot: string): Promise<StatusReport> {
  const files: StatusReport["files"] = [];
  for (const patch of PATCHES) {
    try {
      const src = await fs.readFile(path.join(appRoot, patch.file), "utf8");
      files.push({
        id: patch.id,
        file: patch.file,
        state: isPatched(src, patch) ? "patched" : "unpatched",
      });
    } catch (err) {
      if (!(err instanceof PatternDriftError)) {
        throw err;
      }
      files.push({ id: patch.id, file: patch.file, state: "drifted", detail: err.message });
    }
  }
  const overall: OverallState = files.some((f) => f.state === "drifted")
    ? "drifted"
    : files.every((f) => f.state === "patched")
      ? "patched"
      : "unpatched";
  return { overall, files };
}

export async function hasBackup(storageDir: string, commit: string): Promise<boolean> {
  try {
    await fs.access(path.join(backupDirFor(storageDir, commit), PRODUCT_JSON));
    return true;
  } catch {
    return false;
  }
}

async function copyIfMissing(from: string, to: string): Promise<void> {
  try {
    await fs.access(to);
    return;
  } catch {
    // fall through
  }
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.copyFile(from, to);
}

/**
 * All-or-nothing: computes every new file in memory (throwing on drift before
 * any write), backs up originals, writes atomically, rolls back on failure.
 * Caller is responsible for holding the lock.
 */
export async function applyAll(
  appRoot: string,
  storageDir: string,
  deps: Deps = defaultDeps
): Promise<PatchResult> {
  const install = await readInstall(appRoot);
  const originals = new Map<string, string>();
  const updated = new Map<string, string>();
  const unpatched = new Set<string>();

  for (const file of PATCHED_FILES) {
    const src = await fs.readFile(path.join(appRoot, file), "utf8");
    originals.set(file, src);
    let out = src;
    let fullyOriginal = true;
    for (const patch of PATCHES.filter((p) => p.file === file)) {
      if (isPatched(src, patch)) {
        fullyOriginal = false;
      }
      out = applyPatch(out, patch);
    }
    if (fullyOriginal) {
      unpatched.add(file);
    }
    updated.set(file, out);
  }

  const productText = await fs.readFile(path.join(appRoot, PRODUCT_JSON), "utf8");
  originals.set(PRODUCT_JSON, productText);
  const desktop = updated.get(CHECKSUMMED_FILE);
  if (desktop === undefined) {
    throw new Error(`${CHECKSUMMED_FILE} is not in PATCHES`);
  }
  updated.set(
    PRODUCT_JSON,
    setProductChecksum(productText, CHECKSUM_KEY, computeChecksum(Buffer.from(desktop, "utf8")))
  );

  const toWrite = [...updated.keys()].filter((f) => updated.get(f) !== originals.get(f));
  if (toWrite.length === 0) {
    return { changed: false, written: [] };
  }

  // Backups: current commit only, only of files that are still original.
  const backupDir = backupDirFor(storageDir, install.commit);
  const backupsRoot = path.dirname(backupDir);
  await fs.mkdir(backupsRoot, { recursive: true });
  for (const entry of await fs.readdir(backupsRoot)) {
    if (entry !== install.commit) {
      await fs.rm(path.join(backupsRoot, entry), { recursive: true, force: true });
    }
  }
  for (const file of toWrite) {
    const isOriginal = file === PRODUCT_JSON ? unpatched.has(CHECKSUMMED_FILE) : unpatched.has(file);
    if (isOriginal) {
      await copyIfMissing(path.join(appRoot, file), path.join(backupDir, file));
    }
  }

  const written: string[] = [];
  try {
    for (const file of toWrite) {
      await deps.write(path.join(appRoot, file), updated.get(file) as string);
      written.push(file);
    }
  } catch (err) {
    for (const file of written) {
      await atomicWrite(path.join(appRoot, file), originals.get(file) as string).catch(() => undefined);
    }
    throw err;
  }
  return { changed: true, written };
}

/** Copies backups for the current commit back into the app bundle. */
export async function restoreAll(
  appRoot: string,
  storageDir: string,
  deps: Deps = defaultDeps
): Promise<{ restored: string[] }> {
  const install = await readInstall(appRoot);
  const backupDir = backupDirFor(storageDir, install.commit);
  const files = [...PATCHED_FILES, PRODUCT_JSON];
  const available: string[] = [];
  for (const file of files) {
    try {
      await fs.access(path.join(backupDir, file));
      available.push(file);
    } catch {
      // not backed up
    }
  }
  if (available.length === 0) {
    throw new Error(
      `No backup for Cursor commit ${install.commit.slice(0, 7)}. Reinstall Cursor to restore the original files.`
    );
  }
  const contents = new Map<string, Buffer>();
  for (const file of available) {
    contents.set(file, await fs.readFile(path.join(backupDir, file)));
  }
  const restored: string[] = [];
  for (const file of available) {
    await deps.write(path.join(appRoot, file), contents.get(file) as Buffer);
    restored.push(file);
  }
  return { restored };
}
