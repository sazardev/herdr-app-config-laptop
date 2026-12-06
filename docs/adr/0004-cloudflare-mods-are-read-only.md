# ADR-0004: Cloudflare mods are read-only

**Status:** Accepted

## Context

The Cloudflare API can create, change and delete Workers, DNS, R2 objects,
tokens and more. A panel with buttons is one misclick away from damage, and
the token is read-only anyway.

## Decision

The Cloudflare and Cloudflare deploys mods never send anything but `GET`
requests (and GraphQL queries). Anything that changes the account is done in
the dashboard, which rows open in the browser.

## Consequences

- No accidental writes; the code is simpler (no forms, no optimistic states).
- Write actions (purge cache, edit DNS, deploy) would need a separate decision,
  a write token, and confirmation flows.
