# Spec: Updates

**Title:** Updates · **Panel id:** `updates` · **Folder:** `mods/updates/`

Arch packages with a newer version available, as `name old → new`.
Right-click copies the package name. Checked on open and on refresh only
(the check can take seconds); no polling.

## Data

```sh
command -v checkupdates >/dev/null && checkupdates || pacman -Qu
```

120 s timeout. Lines are parsed as `name old-version -> new-version`
(full transition shown; it is also the row tooltip).

## Looks

Shared `ui.js`: quiet rows, version transition right-aligned in `micro`
dim, "Everything is up to date." empty state.
