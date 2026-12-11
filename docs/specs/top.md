# Spec: Processes (top)

**Title:** Processes · **Panel id:** `top` · **Folder:** `mods/top/`

The machine's busiest programs: PID, name, CPU%, memory% + RSS, with a
two-click kill. Sort chips (cpu/mem, remembered) and a filter field.

## Data

Every 5 s while shown, one round (top 200 by CPU, then sorted client-side):

```sh
ps -eo pid=,%cpu=,%mem=,rss=,comm= --sort=-%cpu | head -n 200
```

Unchanged output skips the redraw. Kill is `kill -TERM <pid>` (hidden for
pid 1); right-click copies a summary line.

## Looks

Shared `ui.js`: header with sort chips, `size()` rows, CPU value colored
by `tone()`, memory column dropped below `NARROW`.
