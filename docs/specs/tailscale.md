# Spec: Tailscale

**Title:** Tailscale · **Panel id:** `tailscale` · **Folder:** `mods/tailscale/`

The tailnet at a glance: this machine, its exit node, and every peer with its
address, system, relay and last seen.

## Files

`main.js`, `mod.json` (`{ "place": "none", "title": "Tailscale" }`),
`icon.svg`, `ui.js`.

## Data

`tailscale status --json` every 10 s while visible (and on refresh). Fields
read from the JSON:

- `BackendState`, `Version`, `MagicDNSSuffix`
- `Self`: `HostName`, `DNSName`, `OS`, `TailscaleIPs`, `Relay`, `Online`
- `ExitNodeStatus` (when an exit node is in use)
- `Peer` (a map): `HostName`, `OS`, `Online`, `LastSeen`, `Relay`,
  `ExitNodeOption`, `TailscaleIPs`

Peers are sorted online first, then by last seen.

## State

None persisted (ping results live in memory).

## Looks

- **Header**: network icon, "Tailscale", version.
- **This machine**: online dot, host name, OS tag; DNS name and IPv4 (click to
  copy), relay, exit node when set.
- **Peers** (`online/total online`): online dot, host name, OS tag (hidden
  when narrow), `exit` tag, online/last seen. Second line: IP, relay (hidden
  when narrow), `ping`, `copy`.
- A ping result replaces the second line's tail: `pong …`, or `no answer`.

## Interactions

- Click a value (DNS name, address) → copies it.
- `ping` → `timeout 6 tailscale ping -c 1 <ip>`; result in the row.
- `copy` → copies the peer IP.

## Failure modes

- Tailscale not running → error box with its message, or
  `Tailscale is <state>.` when the CLI answers but the backend is off.
- `tailscale` missing → the error box shows the exec message.

## Verification

Rendered with the real tailnet (5 peers, 0 online at the time) at 368 px. Copy
and ping actions were not executed in tests.
