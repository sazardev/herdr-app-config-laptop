# ADR-0006: One shell round per refresh, gated by visibility

**Status:** Accepted

## Context

Many data sources need several commands (`docker ps`, `docker stats`, `df`,
`lsblk`, `wpctl`, `ss`, …). Spawning one `exec` per command multiplies latency
and process overhead, and a mod's timer keeps running while the panel is
hidden, which wastes battery.

## Decision

- Gather with **one `sh -c` invocation** that prints tagged sections
  (`@@ps`, `@@stats`, …), parsed in JS. Each value is tagged or JSON, so the
  parser never guesses.
- Timers check `window()?.visible` and do nothing when the window is hidden.
- Cadences are chosen per cost: 5 s (audio), 7 s (Docker), 10 s (ports,
  Tailscale), 60 s (repos, disk), 5 min (Cloudflare, deploys).
- Slow interactive work (folder scans, container details) is separate and
  cached or on demand, with explicit timeouts.

## Consequences

- One process per refresh instead of 5–7.
- Data is consistent within a round (all sections from the same moment).
- A failure in one section is isolated by parsing each section separately.
- The panel may be hidden while the window is visible, so refreshes still
  happen then; that is accepted for now (there is no per-block visibility API).
