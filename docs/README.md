# Documentation

Everything known about this Herdr setup and the personal mods in it, grouped by
kind. Written to be read by a person and by an agent with no prior context.

## Where to look

| I want to… | Read |
|---|---|
| Understand how a panel looks and why | [`design/design-system.md`](design/design-system.md) |
| Know what one panel does, exactly | [`specs/`](specs/) — one file per mod |
| Know why something is built this way | [`adr/`](adr/) — decisions, one per file |
| Set up a token, add a panel, fix a broken render | [`operations.md`](operations.md) |
| Work in this repo as an agent | [`agents.md`](agents.md) |
| See what changed in a release | [`../CHANGELOG.md`](../CHANGELOG.md) |

## Ground truth

The code is the truth; this documentation describes it. Every mod is a folder
under `mods/<name>/` with `main.js`, `mod.json`, `ui.js` (the shared look) and
its own assets. The layout that places them is `layouts/omarchy.json`.

Herdr's own manual for mods is the generated `AGENTS.md` at the repo root (it is
rewritten on every app start and is git-ignored; do not edit it) and the type
files `gpui-kit.d.ts` / `herdr.d.ts`.
