# Spec: App bar options

**Title:** App bar options · **Mod id:** `appbar-settings` · **Folder:** `mods/appbar-settings/`

A small popup with real radio groups for what the tab bar shows. It is the
friendly front end of the layout options that Settings > Look also lists, so
both stay in sync.

## Files

`main.js`, `mod.json` (a `none` place, an overlay size of 260×470 and a palette
entry "App bar options").

## Opened from

- Right-click on the fold chevron at the right of the tab bar (`icon-tabs`).
- The command palette (`mod.open { name: "appbar-settings" }`).

## Data

`~/.config/herdr-app/settings.json`, key `layouts.omarchy.appbar_*`:

| Key | Controls |
|---|---|
| `appbar_panel_buttons` | the whole panel strip |
| `appbar_files` … `appbar_disk` | one button each (14) |
| `appbar_window_buttons` | minimize / maximize / close |

Each value is `"show"` or `"hide"` (older boolean `false` counts as hide).

## Writes

A click reads the file, changes one key, and writes it back only if the file
still matches what was read (`writeTextFile(path, text, expected)`), so a
concurrent write by the app is never clobbered. The app picks the change up
live; `icon-tabs` reads it through `layoutOptions()`.

## Looks

`App bar` title and a `done` chip, then `All panel buttons`, a `Panel buttons`
group with one radio pair per panel, and a `Window` group. A radio is an 11 px
circle: filled with the accent and a background-colored dot when selected,
otherwise the hover gray. The just-changed label turns accent for a moment.
Errors (a missing or unreadable file) show in the blocked color.

## Verification

Rendered in the app: the radio list for all 16 options. The writes were
verified by setting option values in `settings.json` and watching the bar
change; the popup's own write path (clicking a radio) could not be driven from
the shell, but it uses the same file the app reads live.
