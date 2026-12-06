# Notes for agents in this folder

This repo documents itself: start with `docs/agents.md`, then
`docs/README.md`.

- Never commit `cloudflare.json` (it holds an API token; it is excluded in
  `.git/info/exclude`).
- `ui.js` is one design copied into every personal mod: keep the copies in
  sync.
- Verify a mod at runtime, not only with `herdr-app check`.
