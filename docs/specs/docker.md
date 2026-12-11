# Spec: Docker (simple)

**Title:** Docker · **Panel id:** `docker` · **Folder:** `mods/docker/`

The compact Docker panel: containers (all/running/stopped, live stats,
expandable logs/env/config/mounts/network detail), images, volumes,
networks and system df, with start/stop/restart/pause/remove actions.
`docker-pro` is the full-featured sibling; this one stays small.

## Data

One `docker` call per view through `sh -c` (30 s timeout), refreshed
every 5 s and logs every 3 s while a container is open. `docker ps`
asks only for the fields the rows show — `{{json .}}` embeds the whole
compose Labels map and made the panel dump raw output as an error.

## Looks

Header tabs and filter pills in the shared chip metrics, expanded
container detail on a `surface` card, errors capped to one short line.
