# Spec: Cloudflare

**Title:** Cloudflare · **Panel id:** `cloudflare` · **Folder:** `mods/cloudflare/`

A read-only dashboard of the Cloudflare account in one scroll: who the account
is, what runs there, and how it is doing. It never writes anything to
Cloudflare (see [ADR-0004](../adr/0004-cloudflare-mods-are-read-only.md)).

## Files

| File | Role |
|---|---|
| `main.js` | The view, its state, sections and setup/error screens |
| `api.js` | Config file, REST/GraphQL calls, parsers and formatters |
| `cloud.svg` | The colored cloud (header image and tab bar icon) |
| `mod.json` | `{ "place": "none", "title": "Cloudflare" }` |
| `ui.js` | The shared look |

## Credentials

`~/.config/herdr-app/cloudflare.json`:

```json
{ "api_token": "…", "account_id": "optional" }
```

Read on init and whenever "Check again" is pressed. Without `account_id` the
first account visible to the token is used. The token is a read-only "Read all
resources" API token (see [ADR-0003](../adr/0003-cloudflare-read-only-token.md)).

## Data

One pass, each part failing on its own (a missing permission only empties its
section and adds a line to `errors`):

REST `https://api.cloudflare.com/client/v4`:

- `/accounts` (when no account id is configured)
- `/accounts/:id`, `/accounts/:id/workers/subdomain`
- `/zones?account.id=:id`
- `/accounts/:id/workers/scripts`, `/workers/routes`
- `/accounts/:id/pages/projects`
- `/accounts/:id/r2/buckets`
- `/accounts/:id/d1/database`
- `/accounts/:id/storage/kv/namespaces`
- `/accounts/:id/vectorize/v2/indexes`
- `/accounts/:id/queues`

GraphQL analytics (`/graphql`), over the selected range (`24h`, `7d`, `30d`):

- Zone traffic: `httpRequests1hGroups` (24 h) or `httpRequests1dGroups` (7/30 d)
  → requests, bytes, cached, threats.
- Workers: `workersInvocationsAdaptive` → requests and errors per script.
- R2: `r2StorageAdaptiveGroups` → objects and size per bucket (last 24 h max).
- D1: `d1AnalyticsAdaptiveGroups` → reads, writes, rows per database.

## State

| Where | Key | Meaning |
|---|---|---|
| `localStorage` | `cf.range` | `24h` / `7d` / `30d` (default `7d`) |
| Memory | `data`, `cfg`, `error`, `updatedAt` | The last load |

The token is never displayed again after saving (the input is masked).

## What is shown

- **Account**: zone name, plan and status, Workers subdomain, then metric
  lines: Workers, Pages, R2 size, D1 size, KV, Vectorize.
- **Traffic**: range pills, bar chart (requests per hour/day), totals for
  requests, bandwidth, cached %, threats.
- **Workers**: every script with requests and errors, plus routes.
- **Pages**: projects with domains and last deploy.
- **R2 / D1 / KV / Vectorize**: one row per resource, with size/activity.

## Refresh

- On open, on range change, on the refresh button.
- Every 5 minutes while the window is visible.

## Failure modes

- No token → setup screen (paste token, optional account id, "Open API tokens"
  opens the dashboard, "Check again" re-reads the file).
- Token rejected → error screen with the API message, "Try again" and
  "Use another token".
- One section without permission → that section shows `unavailable: …`.
- Expired token → same as rejected; the message names the API error.

## Verification

Checked at runtime with real data: zone, 13 Workers, 7 Pages projects, 5 R2
buckets, 6 D1 databases, 3 KV namespaces, 2 Vectorize indexes, 7 days of traffic.
Rendering of the setup screen (no token) and the data view were both verified.
