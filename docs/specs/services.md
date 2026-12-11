# Spec: Services

**Title:** Services · **Panel id:** `services` · **Folder:** `mods/services/`

Systemd services that failed (first, so they are seen) and those running.
Click a row for a short `systemctl status` detail; right-click copies the
unit name.

## Data

Every 15 s while shown, one tagged shell round:

```sh
systemctl --failed --no-legend --no-pager
systemctl list-units --type=service --state=running --no-legend --no-pager
```

Detail on demand: `systemctl status <unit> --no-pager` (first 14 lines).
Unchanged output skips the redraw.

## Looks

Shared `ui.js`: section headings with counts, status dots (green running,
red failed), expanded detail on a `surface` card.
