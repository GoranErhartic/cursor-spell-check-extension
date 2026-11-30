#!/bin/bash
# Emergency restore for LazyDevSpellCheck. Use when a patched Cursor will not start.
# Copies the backups saved by the extension back into the Cursor app bundle.
set -euo pipefail

APP="${CURSOR_APP:-/Applications/Cursor.app}/Contents/Resources/app"
STORAGE="${LAZYDEV_SPELLCHECK_STORAGE:-$HOME/Library/Application Support/Cursor/User/globalStorage/lazydevai.lazydevspellcheck}"

if pgrep -x Cursor >/dev/null; then
  echo "Cursor is running. Quit it completely (Cmd+Q) and run this again." >&2
  exit 1
fi

COMMIT="$(plutil -extract commit raw "$APP/product.json")"
BACKUP="$STORAGE/backups/$COMMIT"

if [ ! -d "$BACKUP" ]; then
  echo "No backup for Cursor commit ${COMMIT:0:7} in: $STORAGE/backups" >&2
  echo "Reinstall Cursor to restore the original files." >&2
  exit 1
fi

restored=0
for rel in out/main.js out/vs/workbench/workbench.desktop.main.js out/vs/workbench/workbench.glass.main.js product.json; do
  if [ -f "$BACKUP/$rel" ]; then
    cp -p "$BACKUP/$rel" "$APP/$rel.tmp"
    mv "$APP/$rel.tmp" "$APP/$rel"
    echo "restored $rel"
    restored=$((restored + 1))
  fi
done

if [ "$restored" -eq 0 ]; then
  echo "Backup folder was empty. Reinstall Cursor." >&2
  exit 1
fi
echo "Done. Start Cursor again."
