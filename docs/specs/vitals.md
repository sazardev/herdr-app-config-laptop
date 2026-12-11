# Spec: Vitals

**Title:** Vitals · **Panel id:** `vitals` · **Folder:** `mods/vitals/`

Machine status at a glance: CPU (sparkline + load), memory and swap,
disk, battery when present, network rates, temperature, uptime and
remote machines.

## Data

One cheap shell round every 2 s while the panel is the one in front
(`/proc/stat`, `/proc/meminfo`, `/proc/loadavg`, `/proc/net/dev`, `df`,
thermal zones). Rates are computed between samples. Hidden panels do
not sample.

## Looks

Shared `ui.js` (copied here like every personal mod): 36 px header,
section headings, `tone()` bars, footer with uptime and battery.
