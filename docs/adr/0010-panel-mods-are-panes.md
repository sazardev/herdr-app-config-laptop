# ADR-0010: Panel mods are panes of the tab

**Status:** Accepted (supersedes [ADR-0001](0001-panel-mods-in-the-right-sidebar.md))

## Context

The personal mods lived as blocks in the `panel-body` stack of
`layouts/omarchy.json`: one fixed 368 px column at the right, one mod
visible at a time, opened and closed with `layout.select`/`layout.show`.
Herdr also treats a mod opened with `pane.split {mod}` or
`tab.new {mod}` as a real pane of the tab: it splits, zooms, closes,
swaps, resizes and drags (the top grip) like a terminal, is saved with
its tab, and answers to the same `pane.*` commands and keys
(`pane.go` included).

## Decision

Mods are panes. The `panel` column and the `panel-body` stack are gone
from `layouts/omarchy.json`; panes have no frame and no app header bar
(tried with the shipped `pane` header and a border/focus frame, removed
at the person's request along with every other border, shadow and
gradient in the layout and the personal mods: mods draw their own title
row, terminals stay clean). Pane commands and the drag grip work
regardless.

- The app-bar buttons (`mods/icon-tabs`) toggle a pane: open with
  `pane.split --direction right` (sized back to the old panel width),
  focus it when the tab already has it open, close it when it has focus.
  Highlighted means open in this tab. The palette's Panel entries do the
  same. Nothing is remembered per space anymore: a pane belongs to its
  tab, so each tab keeps the mods it opened, at the sizes it was left in.
- Mods declare `"focusable": true` so `pane.go` and keys treat them as
  panes. Files/Changes are shipped mods and stay untouched; they open as
  panes without `bare`.
- Polling gates follow the copy: `panelShown()` in the shared `ui.js`
  (and the equivalents in `github`, `git-panel` and `docker`) counts a
  pane copy as shown when a pane of that mod is in the shown tab and not
  zoomed over. A pane copy is not told its pane id, so identification is
  by mod + shown tab. The mods' close buttons close their pane
  (`closeOwnPane` in `ui.js`).

## Consequences

- Several mods can be open at once, beside terminals, in any split
  arrangement; they move with the pane drag grip and `pane.swap`, zoom
  with `pane.zoom`/`ctrl-shift-z`, and close with `pane.close`.
- A fresh pane opens at the old panel width (368 px) via a resize after
  the split; dragging the divider afterwards is kept by the tab.
- Copies multiply per tab, so the visibility gates matter: a background
  tab's copies do not poll (same-mod panes in two tabs are the known
  approximation: both pass the gate).
- `git-panel` anchors its repo to a terminal pane of its own tab instead
  of the focused pane, since its own pane has no folder.
- Each mod draws its own header row (title, controls or tabs); terminals
  have no header, as before this change.
- The app-bar settings popup loses "Panel width" (pane sizes are the
  person's drags now). The `appbar_*` button switches stay.
