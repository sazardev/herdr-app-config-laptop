# ADR-0002: One shared UI kit, copied into each mod

**Status:** Accepted

## Context

Eight panel mods must look like one system. A mod's imports are resolved
inside its own folder: `import ... from "../_shared/ui.js"` fails with
`module resolves outside the application directory`. The app's own styles
(Omarchy sidebar) are not exported anywhere either.

## Decision

`ui.js` is one file, maintained as a single source, and copied into every
personal mod folder. Each mod imports it as `./ui.js`.

## Consequences

- The look is defined once and used identically everywhere.
- Changing a helper means copying the new `ui.js` into every mod (see
  `docs/agents.md` for the checklist).
- A mod remains self-contained and can be shared alone.
- If Herdr ever allows imports between mod folders, the copies can collapse
  back into one file; the API of `ui.js` would not change.
