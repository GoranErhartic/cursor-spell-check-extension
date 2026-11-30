import { describe, expect, it } from "vitest";
import { PATCHES, PatternDriftError, applyPatch, isPatched } from "../src/patches";

const MAIN_OFF =
  'webPreferences:{...r,spellcheck:!1,zoomFactor:M9(t.zoomLevel??o?.zoomLevel),autoplayPolicy:"user-gesture-required",enableBlinkFeatures:"HighlightAPI",sandbox:!0}';
const MAIN_OTHER = 'e.useCodeCache?"bypassHeatCheck":"none",spellcheck:!1,zoomFactor:M9(n.zoomLevel),sandbox:!0}';
const WB_OFF = (v: string) =>
  `get turnOffCmdZ(){return ${v}.externalHistoryBundle!==void 0},spellCheck:!1,autoCapitalize:"off"`;

const LEXICAL_OFF = (fn: string, v: string, merge: string) =>
  `function ${fn}(${v}){${v}=${merge}({role:"textbox",spellCheck:!0},${v});const[t]=Sm()`;

const [main, desktop, glass, lexicalDesktop, lexicalGlass] = PATCHES;

describe("patches", () => {
  it("patches main.js and leaves other spellcheck:!1 untouched", () => {
    const src = `${MAIN_OFF};${MAIN_OTHER}`;
    expect(isPatched(src, main)).toBe(false);
    const out = applyPatch(src, main);
    expect(out).toContain('spellcheck:!0,zoomFactor:M9(t.zoomLevel??o?.zoomLevel),autoplayPolicy');
    expect(out).toContain(MAIN_OTHER);
    expect(isPatched(out, main)).toBe(true);
  });

  it("patches workbench files with different variable names", () => {
    for (const [patch, v] of [
      [desktop, "e"],
      [glass, "t"],
    ] as const) {
      const out = applyPatch(`x;${WB_OFF(v)};y`, patch);
      expect(out).toBe(`x;${WB_OFF(v).replace("spellCheck:!1", "spellCheck:!0")};y`);
      expect(isPatched(out, patch)).toBe(true);
    }
  });

  it("turns off the shared Lexical spellCheck default in both bundles", () => {
    for (const [patch, src] of [
      [lexicalDesktop, LEXICAL_OFF("kAr", "e", "VS")],
      [lexicalGlass, LEXICAL_OFF("r$r", "t", "O_")],
    ] as const) {
      expect(isPatched(src, patch)).toBe(false);
      const out = applyPatch(src, patch);
      expect(out).toBe(src.replace("spellCheck:!0", "spellCheck:!1"));
      expect(isPatched(out, patch)).toBe(true);
    }
  });

  it("leaves the chat input patch and Lexical default independent in one file", () => {
    const src = `${LEXICAL_OFF("kAr", "e", "VS")};${WB_OFF("e")}`;
    const out = applyPatch(applyPatch(src, desktop), lexicalDesktop);
    expect(out).toContain('{role:"textbox",spellCheck:!1}');
    expect(out).toContain('spellCheck:!0,autoCapitalize:"off"');
  });

  it("is a no-op when already patched", () => {
    const patched = applyPatch(WB_OFF("e"), desktop);
    expect(applyPatch(patched, desktop)).toBe(patched);
  });

  it("throws on zero matches", () => {
    expect(() => applyPatch("nothing here", desktop)).toThrow(PatternDriftError);
    expect(() => isPatched("nothing here", main)).toThrow(PatternDriftError);
  });

  it("throws on multiple matches and returns nothing", () => {
    const src = `${WB_OFF("e")};${WB_OFF("t")}`;
    expect(() => applyPatch(src, desktop)).toThrow(/drifted/);
  });

  it("throws on mixed patched and unpatched", () => {
    const src = `${applyPatch(WB_OFF("e"), desktop)};${WB_OFF("t")}`;
    expect(() => isPatched(src, desktop)).toThrow(PatternDriftError);
  });
});
