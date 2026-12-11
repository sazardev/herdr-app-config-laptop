# Spec: All commands (cmdhelp)

**Title:** All commands · **Panel id:** `cmdhelp` (overlay) · **Folder:** `mods/cmdhelp/`

Every Herdr command in one searchable reference screen: name, arguments
(`*` marks required), bound keys, and the full description as tooltip.
Enter or click copies the `herdr-app do <name>` invocation.

Opened with `ctrl-shift-h` (both key files) or from the palette.
Navigation: ↑/↓, PgUp/PgDn, Home/End, Esc closes; hover syncs the
selection.

## Data

`herdr`'s `commands()` and `keys()` at render time; bindings are matched
by plain name, `name:arg` shorthand, and JSON actions, across the global
and terminal sections (terminal ones are labelled).

## Looks

Shared `ui.js` chrome (header, search field, footer counts) on the
popover surface; mono command names, pretty key labels via the same
formatter as the palette.
