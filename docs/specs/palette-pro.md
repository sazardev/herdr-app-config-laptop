# Spec: Command palette pro

**Title:** Command palette · **Panel id:** `palette-pro` (overlay) · **Folder:** `mods/palette-pro/`

The frame palette as a personal mod (`ctrl-shift-p` runs
`mod.open:palette-pro`), because frames are rewritten on every start.
Same engine — fuzzy ranking, recents, key hints, layout/theme entries,
mod-declared `palette` entries — plus:

- **Panel group**: one entry per sidebar panel, with its icon; running
  one selects it and shows the panel.
- **Quick group**: new space already running OpenCode/Claude/Grok, and
  the app bar & look configuration popup.
- 12 rows visible, hover selection sync, Home/End keys.

## Data

`herdr`'s `commands()`, `layouts()`, `themes()` and `keys()`; mod
palette entries are read from `mods/*/mod.json` at open.
