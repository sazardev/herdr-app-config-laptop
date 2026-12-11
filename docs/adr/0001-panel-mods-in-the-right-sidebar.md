# ADR-0001: Panel mods live in the right sidebar stack

**Status:** Superseded by [ADR-0010](0010-panel-mods-are-panes.md)

## Context

Herdr can show a mod as a floating window, a popup, a dialog, or as a block
inside a layout. The person asked for Cloudflare "in the sidebar, working like
files or git", not a modal.

## Decision

Personal dashboard mods are blocks in the `panel-body` stack of
`layouts/omarchy.json`, the same place as the shipped Files, Changes, Git,
GitHub, Vitals and Docker panels. Their buttons live in the tab bar (the
`icon-tabs` mod), which also remembers the last panel per space.

The floating window/popup version was built first and then removed.

## Consequences

- The panel is one column: at most one of these mods is visible at a time.
- They share the panel's width (280–900 px), so every mod must be responsive.
- Hiding the panel is done from the tab bar icon (there is no X in the mods).
- The mods also work when opened with `mod.open` as an overlay, but that is not
  their main path.
