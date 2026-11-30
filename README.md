# LazyDevSpellCheck

[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20Me-F16061?logo=ko-fi&logoColor=white)](https://ko-fi.com/goranlegenda)

Personal extension that turns on the macOS spell checker in Cursor's chat input (the prompt box), and only there. You get red underlines, with no right-click suggestions.

## Requirements

- macOS. On other platforms the extension does nothing.
- Cursor installed in `/Applications/Cursor.app`. The patterns were verified against Cursor 3.32.4 (commit `0925c4b`).
- The extension runs as a UI extension (`extensionKind: ["ui"]`), so it always runs on your Mac, also in SSH or dev-container sessions.

## How it works

The extension patches Cursor's app files under `vscode.env.appRoot` and updates the matching checksum in `product.json`, so Cursor does not report a corrupt installation:

| File | Change |
| --- | --- |
| `out/main.js` | Shared window setup: `spellcheck:!1` becomes `spellcheck:!0`. This turns on the spell-check engine for the window. |
| `out/vs/workbench/workbench.desktop.main.js` | Chat input props (`aislash-editor-input`): `spellCheck:!1` becomes `spellCheck:!0`. |
| `out/vs/workbench/workbench.glass.main.js` | The same chat input change, for the Agents window. |
| Both workbench files | Shared Lexical editor default: `{role:"textbox",spellCheck:!0}` becomes `spellCheck:!1`. Other Lexical editors, such as the plan tab, stay unchecked. |
| `product.json` | The checksum of `workbench.desktop.main.js` is recomputed. |

Each pattern must match exactly once. If a Cursor update has changed the minified code, the extension reports "drifted" and writes nothing. Writes are atomic, all files are checked before any is written, and a lock file stops two windows from patching at once.

Cursor does not support patched installs. Run "Restore Original Cursor Files" before reporting a Cursor bug.

## Usage

Commands (Command Palette, category `LazyDevSpellCheck`):

- `Apply Chat Spell Check Patch`: patches the files.
- `Restore Original Cursor Files`: copies the backups back, including the original checksum.
- `Show Patch Status`: shows patched, unpatched or drifted, the Cursor version and commit, and whether a backup exists. Per-file detail goes to the `LazyDevSpellCheck` output channel.

After applying or restoring, quit Cursor fully (Cmd+Q) and reopen it. Reload Window is not enough, because `main.js` only loads when the app starts.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `lazydev.spellcheck.autoApply` | `true` | On startup, if the files are unpatched (for example after a Cursor update), ask "Apply / Skip". It never writes without asking. If the patterns have drifted, it shows one warning per Cursor commit. |

## Backups and emergency restore

Backups of the original files are stored in the extension's global storage, for the current Cursor commit only:

`~/Library/Application Support/Cursor/User/globalStorage/lazydevai.lazydevspellcheck/backups/<commit>/`

A file is only backed up while it is still fully original. Files you patched by hand before installing the extension have no backup here, so restore those from your own copy or reinstall Cursor.

If a bad patch stops Cursor from starting, quit Cursor and run this from Terminal.app:

```bash
bash scripts/restore.sh
```

The script is also inside the installed extension folder. It refuses to run while Cursor is open. The other fallback is reinstalling Cursor, which keeps your settings and extensions.

If you see stale behaviour after patching, delete V8's code cache at `~/Library/Application Support/Cursor/CachedData/<commit>` and restart.

## Development

```bash
pnpm install && pnpm build
```

Then press F5 and pick "LazyDevSpellCheck" from the workspace root, or "Run Extension" when this folder is opened on its own. The Extension Development Host uses your real `/Applications/Cursor.app`, so Apply and Restore there change your actual install. Click "Skip" and use "Show Patch Status" to test without writing.

Checks: `pnpm audit`, `pnpm typecheck`, `pnpm lint`, `pnpm test`.

## Packaging

```bash
pnpm package
cursor --install-extension lazydevspellcheck-0.1.1.vsix
```

Bump `version` in `package.json` before each package. This extension is for personal use and is not published to Open VSX.

## Not in v1

- Right-click spelling suggestions (needs a much larger `main.js` patch).
- A CI job that checks the latest Cursor build for pattern drift.

## Privacy

The extension makes no network requests. It only reads and writes Cursor's local app files and its own global-storage folder.

## Support

If you find this project useful, consider supporting its development:

Buy me a coffee at [ko-fi.com/goranlegenda](https://ko-fi.com/goranlegenda).
