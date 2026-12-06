# Spec: Ports

**Title:** Ports · **Panel id:** `ports` · **Folder:** `mods/ports/`

Every listening socket on this machine, who owns it, and a two-click kill.

## Files

`main.js`, `mod.json` (`{ "place": "none", "title": "Ports" }`), `icon.svg`,
`ui.js`.

## Data

`ss -H -ltunp` (TCP and UDP, listening, numeric, with processes), every 10 s
while the window is visible.

Parsing notes: the protocol prefix and the process column come and go with the
flags and permissions, so the local address is found by its shape (`…:port`),
not by field position. Sockets sharing a port and process are merged (v4, v6,
tcp, udp), keeping every address for the tooltip.

## Looks

- Header: server icon, "Ports", socket count.
- Row: the port (`:8080`), the process name, its PID, (when not narrow) the
  bind address, and the kill control.
- Rows are sorted by port.

## Interactions

- Kill is two-step: the first click turns the control into a red `kill`, the
  second sends `SIGTERM`; it disarms after 3 s. A failed kill shows a note
  (`no permission`, …).
- Sockets owned by root have no PID visible to a normal user: they show `?`
  and cannot be killed.

## State

None persisted.

## Failure modes

- `ss` fails → error box with the message and a retry.
- The sockets are re-read 400 ms after a kill, so the row disappears.

## Verification

Rendered at 368 px and 280 px with real sockets; the address column is hidden
below the breakpoint. The kill action was not executed in tests.
