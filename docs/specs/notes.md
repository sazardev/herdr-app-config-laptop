# Spec: Notes

**Title:** Notes · **Panel id:** `notes` · **Folder:** `mods/notes/`

Capture-first scratchpad: type a line, Enter saves a timestamped `.md`
under `~/Notes/herdr/` (`YYYY-MM-DD-HHMMSS.md`). Recent captures list
below, newest first. Click opens in the default editor (`xdg-open`);
right-click copies the note text.

## Data

Saved with `writeTextFile`; listed with one `ls -t` round (30 newest,
first line as the title). Manual refresh only — no polling.

## Looks

Shared `ui.js`: capture field under the header (search-field metrics),
28 px rows with the capture time in `micro` dim.
