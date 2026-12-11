# herdr-app config (laptop)

This repository is the [Herdr](https://herdr.dev) home folder for this laptop:
layouts, keybindings, themes, and the personal panel mods that show up in the
right sidebar. Herdr writes some files here on every start (`AGENTS.md`,
`gpui-kit.d.ts`, `herdr.d.ts`, `frame/`, runtime state); everything else is
ours.

## Map

| Path | What it is |
|---|---|
| `layouts/*.json` | One whole window per file. `omarchy.json` is the layout in use. |
| `layouts/.state/` | Clicks saved by the app (sizes, shown/hidden, active stack child). Never edited by hand. |
| `keys.json` | Every keybinding. |
| `settings.json` | The person's settings (zoom, sounds, per-layout options). |
| `themes/*.json` | Terminal themes; `omarchy.json` / `omarchy-dark.json` are this setup's. |
| `mods/<name>/` | Personal mods (panels, bars, menus). Shipped Herdr mods live here too but are read-only. |
| `docs/` | This documentation. |
| `VERSION` | The release version, tagged in git. |

## Personal mods

All of these live in the right sidebar panel (`panel-body` in
`layouts/omarchy.json`) and share one look:

| Mod | Title | What it does |
|---|---|---|
| `cloudflare` | Cloudflare | Account, zone traffic, Workers, Pages, R2, D1, KV, Vectorize |
| `cf-deploys` | Cloudflare deploys | Latest Worker and Pages deployments |
| `ports` | Ports | Listening sockets, their process, two-click kill |
| `repo-health` | Repo health | Git state of every repo under a folder |
| `docker-pro` | Docker Pro | Containers, images, volumes, networks, logs, actions |
| `audio` | Audio | PipeWire output, master volume, sinks, app streams, cliamp |
| `tailscale` | Tailscale | This machine, exit node, peers, ping |
| `disk` | Disk | Filesystems, swap, devices, btrfs, folder browser |
| `top` | Processes | Busiest programs by cpu/mem, two-click kill |
| `services` | Services | Failed systemd units first, then running, expandable status |
| `updates` | Updates | Pacman packages with a newer version |

The command palette is `mods/palette-pro` (its own copy of the frame
palette, boosted with one-tap panel entries); `ctrl-shift-p` opens it.
The Herdr themes are generated from the Omarchy Mecha Green palettes by
`scripts/sync-omarchy-theme.py`.

Plus `appbar-settings`, a popup (right-click the tab bar chevron) with radio
options for which app bar buttons show.

## Documentation

Start at [`docs/README.md`](docs/README.md).
