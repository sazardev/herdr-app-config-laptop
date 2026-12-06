# Spec: Docker Pro

**Title:** Docker Pro · **Panel id:** `docker-pro` · **Folder:** `mods/docker-pro/`

The whole Docker engine in one panel: what is using disk, every container with
live stats and history, its inspect, its logs, its actions, plus images,
volumes and networks. It complements (does not replace) the shipped `docker`
mod.

## Files

`main.js`, `mod.json` (`{ "place": "none", "title": "Docker Pro" }`),
`icon.svg`, `ui.js`.

## Data

One shell round every 7 s while visible (and on refresh):

```sh
docker info >/dev/null 2>&1 || error
docker version --format '{{.Server.Version}}'
docker ps -a --format '{{json .}}'
docker stats --no-stream --format '{{json .}}'
docker images --format '{{json .}}'
docker volume ls --format '{{json .}}'
docker network ls --format '{{json .}}'
docker system df --format '{{json .}}'
```

Expanded container, one more round:

```sh
docker inspect "$1"
docker logs --tail "$N" "$1" 2>&1
```

with `N` from 120 / 500 / 1000.

Actions run `docker start|stop|restart <id>` and then re-read everything.

## State

| Where | Key | Meaning |
|---|---|---|
| `localStorage` | `dock.section` | `containers` (default), `images`, `volumes`, `networks` |
| `localStorage` | `dock.tail` | Log lines: 120 (default), 500, 1000 |
| Memory | `history` | CPU% samples per container, last 24 (sparkline) |
| Memory | `expanded`, `detail`, `logs`, `armed`, `busy`, `note` | UI state |

## Looks

- **Header**: container icon, "Docker", daemon dot (green when `docker info`
  answers), server version, refresh.
- **Usage line**: `Images 1.53GB · Containers 5.591MB · Volumes 0B · 569MB
  reclaimable` (from `system df`, units parsed properly).
- **Filter**: an input matching container names/images, image refs, volume and
  network names.
- **Section pills**: Containers / Images / Volumes / Networks with counts.
- **Container row** (two lines): state dot, name, health dot, uptime; second
  line: image, (not narrow) CPU sparkline, `CPU% · MEM%`.
- **Expanded container**: actions Start / Stop / Restart (two-click for Stop
  and Restart), **Shell** (opens `docker exec -it <id> sh` in a new terminal),
  **Copy logs**; ports; Image, Command (copyable), Restart policy, Health, Up
  since / Exit code, Mounts, Networks (copyable), Env vars; logs with a level
  color, a tail selector and right-click-to-copy per line (ANSI stripped).
- Containers are grouped by `com.docker.compose.project` when present.
- Images: click copies `repo:tag`; `dangling` tag. Volumes: driver. Networks:
  driver, `internal` tag.

## Safety

- Destructive actions (stop, restart) need a second click within 3 s.
- Nothing is pruned or removed: no `rm`, `prune`, or `down` exists in this mod.

## Failure modes

- Daemon down → header dot red, error screen with `docker info`'s message
  (e.g. "Cannot connect to the Docker daemon…").
- Permission denied → the same screen shows Docker's message.
- Empty sections → "No containers.", "No images.", …

## Limits

- At most 24 CPU samples per container (in memory, lost on restart).
- Logs are the last 40 lines of the selected tail.
- `docker stats --no-stream` takes about a second on a busy machine; the 7 s
  poll leaves room for it.

## Verification

Rendered with the real engine: usage line, the `omarchy-windows` container
(exited, 255), compose grouping, expanded inspect, logs, tail pills, 4 networks,
2 images, empty volumes. Actions were not executed against the real container.
