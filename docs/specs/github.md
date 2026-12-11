# Spec: GitHub

**Title:** GitHub · **Panel id:** `github` · **Folder:** `mods/github/`

The focused terminal's GitHub repository: issues, pull requests with
check rollups, workflow runs, repository overview and topics. With no
repository in focus, a blankslate offers choosing one.

## Data

Driven by the `gh` CLI (see `gh.js`); state icons and colors follow
GitHub Primer (theme-aware light/dark palettes in `ui.js`), except the
primary button, which is warm amber on dark themes. Relative times use
GitHub's style ("3h", "on Sep 21").

## Looks

Its own kit (`mods/github/ui.js`): Primer chips, counters, segmented
controls, blankslates and skeletons. Deliberately GitHub-looking rather
than Omarchy-quiet, except the primary button (see CHANGELOG v0.4.0).
