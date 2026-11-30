import { promises as fs } from "node:fs";
import * as path from "node:path";

const STALE_LOCK_MS = 60_000;

/** Writes `file.tmp` next to the target (same mode) and renames it over the target. */
export async function atomicWrite(file: string, data: string | Buffer): Promise<void> {
  const tmp = `${file}.tmp`;
  const { mode } = await fs.stat(file);
  try {
    await fs.writeFile(tmp, data, { mode });
    await fs.chmod(tmp, mode);
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

export class LockHeldError extends Error {
  constructor() {
    super("Another window is already patching Cursor. Try again in a moment.");
    this.name = "LockHeldError";
  }
}

/** Runs `fn` while holding `<dir>/patch.lock` (created with flag wx). */
export async function withLock<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  await fs.mkdir(dir, { recursive: true });
  const lock = path.join(dir, "patch.lock");
  let handle: fs.FileHandle | undefined;
  for (let attempt = 0; attempt < 2 && !handle; attempt++) {
    try {
      handle = await fs.open(lock, "wx");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
        throw err;
      }
      const age = Date.now() - (await fs.stat(lock).catch(() => ({ mtimeMs: Date.now() }))).mtimeMs;
      if (age < STALE_LOCK_MS) {
        throw new LockHeldError();
      }
      await fs.rm(lock, { force: true });
    }
  }
  if (!handle) {
    throw new LockHeldError();
  }
  try {
    await handle.writeFile(String(process.pid));
    await handle.close();
    return await fn();
  } finally {
    await fs.rm(lock, { force: true });
  }
}
