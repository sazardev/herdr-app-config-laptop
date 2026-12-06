# Spec: Cloudflare deploys

**Title:** Cloudflare deploys · **Panel id:** `cf-deploys` · **Folder:** `mods/cf-deploys/`

The latest deployment of every Worker and Pages project, newest first, so the
question "what did I deploy recently?" is answered without the dashboard.

## Files

`main.js`, `mod.json` (`{ "place": "none", "title": "Cloudflare deploys" }`),
`icon.svg`, `ui.js`.

## Credentials

The same `~/.config/herdr-app/cloudflare.json` as the Cloudflare panel; it only
reads `api_token` and `account_id`.

## Data

- `/accounts/:id/workers/scripts` → `modified_on` per Worker.
- `/accounts/:id/pages/projects` → `latest_deployment.created_on` and the
  trigger branch/environment per project.
- If no account id is configured: `/accounts` and the first one.

Merged into one list sorted by date, newest first.

## Looks

- Header: icon, "Deploys", count.
- Row: a dot (amber Worker, blue Pages), the name, a tag with the branch (or
  `worker`/`pages`), and the age (`30m`, `2d`, `never`).
- Click a row: opens that resource in the Cloudflare dashboard with the
  system opener (`xdg-open`, `open`, `cmd /c start`).

## State

None persisted. Memory only.

## Refresh

Every 5 minutes while visible, and on the refresh button.

## Failure modes

- No token → a line saying to connect Cloudflare first, with an "Open
  Cloudflare" button that switches the panel to the Cloudflare mod.
- API error → `errorBox` with the message and "Try again".

## Verification

Rendered with real data (Worker and Pages rows with relative times). Clicking
(which launches the browser) was not executed in tests.
