# ADR-0003: Cloudflare access through a read-only API token

**Status:** Accepted

## Context

The machine already had a Wrangler OAuth session
(`~/.config/.wrangler/config/default.toml`). It works with the API but expires
within hours (Wrangler refreshes it), carries write scopes, and belongs to a
CLI, not to a panel.

## Decision

The Cloudflare mods read a token from
`~/.config/herdr-app/cloudflare.json`:

```json
{ "api_token": "…", "account_id": "optional" }
```

The token is a user API token created from the dashboard with the **Read all
resources** template (read-only over all zones and the account). It was
created once through the browser (the dashboard session was already open) and
saved to that file with mode `600`.

## Consequences

- Stable credentials: no expiry dance, no dependency on Wrangler.
- Read-only by construction: the mods cannot change the account even if a
  code path were wrong.
- The file must never be committed (see ADR-0008).
- If the token is revoked, the mods show the API's authentication error and
  offer "Use another token".
- Billing/plan usage is not available to a read-only token; the panels show
  what the API exposes instead.
