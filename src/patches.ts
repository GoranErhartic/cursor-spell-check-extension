export interface Patch {
  id: string;
  /** Path relative to the Cursor app root (vscode.env.appRoot). */
  file: string;
  /** Matches the original (spell check off) code. Must have global flag. */
  unpatched: RegExp;
  /** Matches the patched (spell check on) code. Must have global flag. */
  patched: RegExp;
  /** Replacement string applied to `unpatched` matches. */
  replacement: string;
  expectedCount: number;
}

export class PatternDriftError extends Error {
  constructor(
    readonly patchId: string,
    detail: string
  ) {
    super(`Pattern drifted for ${patchId}: ${detail}`);
    this.name = "PatternDriftError";
  }
}

const MAIN_TAIL = String.raw`,zoomFactor:[^,]+,autoplayPolicy:"user-gesture-required",enableBlinkFeatures:"HighlightAPI"`;
const WORKBENCH_HEAD = String.raw`(get turnOffCmdZ\(\)\{return [\w$]+\.externalHistoryBundle!==void 0\},spellCheck:)`;
const WORKBENCH_TAIL = String.raw`(,autoCapitalize:"off")`;

// Shared Lexical content-editable defaults to spellCheck:true, which underlines
// every Lexical editor (e.g. the plan tab) that doesn't pass spellCheck itself.
const LEXICAL_HEAD = String.raw`(function [\w$]+\([\w$]+\)\{[\w$]+=[\w$]+\(\{role:"textbox",spellCheck:)`;
const LEXICAL_TAIL = String.raw`(\},[\w$]+\))`;

function workbenchPatch(id: string, file: string): Patch {
  return {
    id,
    file,
    unpatched: new RegExp(`${WORKBENCH_HEAD}!1${WORKBENCH_TAIL}`, "g"),
    patched: new RegExp(`${WORKBENCH_HEAD}!0${WORKBENCH_TAIL}`, "g"),
    replacement: "$1!0$2",
    expectedCount: 1,
  };
}

function lexicalDefaultPatch(id: string, file: string): Patch {
  return {
    id,
    file,
    unpatched: new RegExp(`${LEXICAL_HEAD}!0${LEXICAL_TAIL}`, "g"),
    patched: new RegExp(`${LEXICAL_HEAD}!1${LEXICAL_TAIL}`, "g"),
    replacement: "$1!1$2",
    expectedCount: 1,
  };
}

export const PATCHES: readonly Patch[] = [
  {
    id: "main",
    file: "out/main.js",
    unpatched: new RegExp(`spellcheck:!1(${MAIN_TAIL})`, "g"),
    patched: new RegExp(`spellcheck:!0(${MAIN_TAIL})`, "g"),
    replacement: "spellcheck:!0$1",
    expectedCount: 1,
  },
  workbenchPatch("workbenchDesktop", "out/vs/workbench/workbench.desktop.main.js"),
  workbenchPatch("workbenchGlass", "out/vs/workbench/workbench.glass.main.js"),
  lexicalDefaultPatch("lexicalDefaultDesktop", "out/vs/workbench/workbench.desktop.main.js"),
  lexicalDefaultPatch("lexicalDefaultGlass", "out/vs/workbench/workbench.glass.main.js"),
];

/** Distinct files touched by PATCHES, in order. */
export const PATCHED_FILES: readonly string[] = [...new Set(PATCHES.map((p) => p.file))];

/** The only file in PATCHES that product.json checksums. */
export const CHECKSUMMED_FILE = "out/vs/workbench/workbench.desktop.main.js";
/** Key of that file inside product.json `checksums`. */
export const CHECKSUM_KEY = "vs/workbench/workbench.desktop.main.js";

function count(source: string, re: RegExp): number {
  return source.match(re)?.length ?? 0;
}

/**
 * true: exactly the expected number of patched matches and no unpatched ones.
 * false: exactly the expected number of unpatched matches and no patched ones.
 * Anything else throws PatternDriftError.
 */
export function isPatched(source: string, patch: Patch): boolean {
  const off = count(source, patch.unpatched);
  const on = count(source, patch.patched);
  if (on === patch.expectedCount && off === 0) {
    return true;
  }
  if (off === patch.expectedCount && on === 0) {
    return false;
  }
  throw new PatternDriftError(
    patch.id,
    `expected ${patch.expectedCount} match, found ${off} unpatched and ${on} patched`
  );
}

/** Returns patched source. Already-patched source is returned unchanged. */
export function applyPatch(source: string, patch: Patch): string {
  if (isPatched(source, patch)) {
    return source;
  }
  return source.replace(patch.unpatched, patch.replacement);
}
