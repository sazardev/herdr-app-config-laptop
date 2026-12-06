# ADR-0005: Two-click confirmation for destructive actions

## Context

Panels have small targets: ending a process in Ports, stopping a container in
Docker Pro. A dialog would interrupt more than it protects, and these actions
are not data-destroying (a container restarts), just disruptive.

## Decision

A destructive action arms on the first click (the control turns red and reads
`kill` / `stop?` / `restart?`) and runs on the second click. It disarms by
itself after 3 seconds, when the row changes, or when another action is armed.

No dialog, no typing to confirm.

## Consequences

- Impossible to trigger by a single misclick.
- No interruption for the common case.
- Truly destructive commands (`docker rm`, `prune`) are deliberately absent.
