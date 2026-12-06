# Spec: Repo health

**Title:** Repo health · **Panel id:** `repo-health` · **Folder:** `mods/repo-health/`

A one-screen view of every git repository under one folder: which ones are
dirty, ahead, behind, and when they last moved. No need to open anything.

## Files

`main.js`, `mod.json` (`{ "place": "none", "title": "Repo health" }`),
`icon.svg`, `ui.js`.

## Data

One shell round over the folder (default `~/Projects`, every 60 s while
visible, and on refresh):

```sh
for d in "$root"/*/; do
  [ -e "$d/.git" ] || continue      # .git dir or worktree file
  git -C "$d" rev-parse --abbrev-ref HEAD
  git -C "$d" rev-list --left-right --count 'HEAD...@{upstream}'
  git -C "$d" status --porcelain | wc -l
  git -C "$d" log -1 --format=%ct
done
```

Each value is tagged (`B`, `C`, `D`, `T`) before a `@@path` block so the parser
never guesses. Depth is one level (repos directly inside the root).

## State

| Where | Key | Meaning |
|---|---|---|
| `localStorage` | `root` | The folder to scan |

Changing the folder uses the system folder picker.

## Looks

- Header: branch icon, "Repos", `N · M dirty`, refresh.
- A small root row: folder icon, the path, "change".
- Row: repo name, branch (when not narrow), `↑ahead`, `↓behind`, `●files`
  changed, last commit age.
- Sorted by changed files, then most recently committed.

## Interactions

- Click a repo: if a space already has that folder it is selected, otherwise a
  new space opens there.
- Click the root row: pick another folder.

## Failure modes

- Folder missing → "No git repos in this folder." plus a pick button.
- Git error → error box with retry.
- Repos that are not git repositories are simply not listed.

## Verification

Rendered with the real `~/Projects` (21 repos, 13 dirty at the time) at 368 px
and 280 px. The space-open action was not executed in tests (it would create a
space).
