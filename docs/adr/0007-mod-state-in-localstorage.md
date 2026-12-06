# ADR-0007: Preferences in localStorage, cross-mod state in shared()

**Status:** Accepted

## Context

Herdr mods have two stores: `localStorage` (per mod and props, persisted) and
`shared()` (one value every mod sees). Most panel state is only interesting to
its own mod.

## Decision

- Per-mod preferences go to `localStorage` with a namespaced key:
  `cf.range`, `dock.section`, `dock.tail`, `root` (repo-health).
- `shared()` is reserved for state other mods must react to. Today only the
  tab bar uses it: `workspace.panels` (which panels exist) and `layout`.
- Ephemeral UI state (expanded rows, armed actions, ping results, the folder
  being browsed, history samples) stays in memory and is lost on restart.

## Consequences

- Preferences survive restarts without polling.
- Nothing else writes to `shared()`, so no mod surprises another.
- A mod can be removed without leaving shared state behind.
