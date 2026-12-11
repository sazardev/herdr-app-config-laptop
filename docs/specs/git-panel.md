# Spec: Git (git-panel)

**Title:** Git · **Panel id:** `git` · **Folder:** `mods/git-panel/`

Source control for the focused terminal's repository, VS Code style:
commit box, staged/unstaged changes with inline diffs, stage/unstage/
discard (two-click), sync/publish, pull requests and the commit graph.

## Data

Git reads go through one locked-down flag set (`--no-optional-locks`,
fsmonitor off) so watching the folder never wakes itself. The real cwd
is resolved through the terminal's foreground process tree (wrappers
hide folder changes). PRs load from the GitHub API every 5 minutes.

## Looks

Header and sections follow the shared look (36 px header with branch
icon, 24 px section bars); diffs and the graph are monospace.
