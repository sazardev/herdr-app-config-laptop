# Spec: Clipboard

**Title:** Clipboard · **Panel id:** `clipboard` · **Folder:** `mods/clipboard/`

Omarchy's clipboard history: click a text entry to copy it back, click an
image entry to open it (`omarchy-clipboard-open`). Right-click is not
needed; the whole row is the action.

## Data

Reads `~/.local/state/omarchy/clipboard-history.json` every 8 s while
shown (through python3: the file can exceed `readTextFile`'s 1 MiB cap);
unchanged content skips the redraw. Entries are
`{"type": "text", "text": …}` or `{"type": "image", "path": …}`; the list
shows capped previews of the first 200, and copying fetches the full
entry on demand. Display is capped at 120 rows, newest first.

## Looks

Shared `ui.js`: single-line 28 px rows, first line of the text as the
label (full text in the tooltip), `IMG` / `N lines` micro tags.
