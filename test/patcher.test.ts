import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { computeChecksum } from "../src/checksum";
import { LockHeldError, atomicWrite, withLock } from "../src/fileOps";
import { applyAll, getStatus, hasBackup, restoreAll } from "../src/patcher";

const MAIN =
  'a{spellcheck:!1,zoomFactor:M9(t.zoomLevel),autoplayPolicy:"user-gesture-required",enableBlinkFeatures:"HighlightAPI"}';
const WB = (v: string) =>
  `function kAr(e){e=VS({role:"textbox",spellCheck:!0},e)};get turnOffCmdZ(){return ${v}.externalHistoryBundle!==void 0},spellCheck:!1,autoCapitalize:"off"`;

let root: string;
let app: string;
let storage: string;

async function setup(files?: Partial<Record<string, string>>) {
  const w = async (rel: string, text: string) => {
    await fs.mkdir(path.dirname(path.join(app, rel)), { recursive: true });
    await fs.writeFile(path.join(app, rel), text);
  };
  const desktop = files?.desktop ?? WB("e");
  await w("out/main.js", files?.main ?? MAIN);
  await w("out/vs/workbench/workbench.desktop.main.js", desktop);
  await w("out/vs/workbench/workbench.glass.main.js", files?.glass ?? WB("t"));
  await w(
    "product.json",
    JSON.stringify(
      {
        version: "1.0.0",
        commit: "abc1234",
        checksums: { "vs/workbench/workbench.desktop.main.js": computeChecksum(desktop) },
      },
      null,
      "\t"
    )
  );
}

const read = (rel: string) => fs.readFile(path.join(app, rel), "utf8");

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "spellcheck-"));
  app = path.join(root, "app");
  storage = path.join(root, "storage");
});
afterEach(() => fs.rm(root, { recursive: true, force: true }));

describe("patcher", () => {
  it("apply then restore round-trips, including checksum", async () => {
    await setup();
    const before = await Promise.all(
      ["out/main.js", "out/vs/workbench/workbench.desktop.main.js", "product.json"].map(read)
    );
    expect((await getStatus(app)).overall).toBe("unpatched");

    const res = await applyAll(app, storage);
    expect(res.changed).toBe(true);
    expect((await getStatus(app)).overall).toBe("patched");
    const product = JSON.parse(await read("product.json"));
    expect(product.checksums["vs/workbench/workbench.desktop.main.js"]).toBe(
      computeChecksum(await read("out/vs/workbench/workbench.desktop.main.js"))
    );
    expect(await hasBackup(storage, "abc1234")).toBe(true);
    expect((await applyAll(app, storage)).changed).toBe(false);

    await restoreAll(app, storage);
    const after = await Promise.all(
      ["out/main.js", "out/vs/workbench/workbench.desktop.main.js", "product.json"].map(read)
    );
    expect(after).toEqual(before);
    expect((await getStatus(app)).overall).toBe("unpatched");
  });

  it("writes nothing when any pattern drifted", async () => {
    await setup({ glass: "no match here" });
    expect((await getStatus(app)).overall).toBe("drifted");
    await expect(applyAll(app, storage)).rejects.toThrow(/drifted/);
    expect(await read("out/main.js")).toBe(MAIN);
    expect(await hasBackup(storage, "abc1234")).toBe(false);
  });

  it("rolls back files already written when a later write fails", async () => {
    await setup();
    let n = 0;
    const deps = {
      write: async (file: string, data: string | Buffer) => {
        if (++n === 3) {
          throw new Error("disk full");
        }
        await atomicWrite(file, data);
      },
    };
    await expect(applyAll(app, storage, deps)).rejects.toThrow("disk full");
    expect(await read("out/main.js")).toBe(MAIN);
    expect(await read("out/vs/workbench/workbench.desktop.main.js")).toBe(WB("e"));
    expect((await getStatus(app)).overall).toBe("unpatched");
  });

  it("removes backups of other commits", async () => {
    await setup();
    await fs.mkdir(path.join(storage, "backups", "old"), { recursive: true });
    await applyAll(app, storage);
    await expect(fs.access(path.join(storage, "backups", "old"))).rejects.toThrow();
  });

  it("restore fails clearly without a backup", async () => {
    await setup();
    await expect(restoreAll(app, storage)).rejects.toThrow(/Reinstall Cursor/);
  });
});

describe("withLock", () => {
  it("blocks a second holder and releases afterwards", async () => {
    await withLock(storage, async () => {
      await expect(withLock(storage, async () => 1)).rejects.toBeInstanceOf(LockHeldError);
    });
    await expect(withLock(storage, async () => 2)).resolves.toBe(2);
  });
});
