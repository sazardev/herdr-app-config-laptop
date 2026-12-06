# ADR-0009: Versioning from v0.1.0 with a VERSION file and tags

**Status:** Accepted

## Context

The repository had no tags and no version file. Releases are meaningful: the
mods are used daily and shared between machines.

## Decision

- `VERSION` at the repo root holds the current version (`0.1.0`).
- Releases are annotated git tags `vX.Y.Z` (semver): patch for fixes, minor for
  new mods or visible features, major for a break in layout/mod compatibility.
- `CHANGELOG.md` lists what changed per version.
- The first release, `v0.1.0`, contains the eight panel mods.

## Consequences

- One place to bump (`VERSION`), one to tag, one to describe
  (`CHANGELOG.md`).
- Tags make it easy to see when a mod appeared and to check out an old state.
