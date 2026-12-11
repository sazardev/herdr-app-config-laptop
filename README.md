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

All of these are panes of the tab (ADR-0010): the app-bar buttons open
them beside the focused pane (`pane.split`), focus them where the tab
already has them open, and close them when focused — so they split,
zoom, swap, resize, drag and answer to `pane.go` like any terminal
pane, and each tab keeps its own set at its own sizes. They share one
look:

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
| `clipboard` | Clipboard | Omarchy clipboard history; click to copy back |
| `notes` | Notes | One-line captures to `~/Notes/herdr/`, click to open |
| `ai-usage` | AI usage | Claude plan windows from the local limits cache |
| `vitals` | Vitals | CPU, memory, disk, network, battery, machines |
| `github` | GitHub | Issues, PRs with checks, and CI runs (`gh`) |
| `git-panel` | Git | Source control: stage, commit, sync, PRs, graph |
| `docker` | Docker | Compact containers/images/volumes panel |

The command palette is `mods/palette-pro` (its own copy of the frame
palette, boosted with one-tap panel entries and quick actions);
`ctrl-shift-p` opens it.
The Herdr themes are generated from the Omarchy Mecha Green palettes by
`scripts/sync-omarchy-theme.py`, and a systemd user service
(`scripts/watch-omarchy-theme.sh`) reapplies them whenever the Omarchy
theme changes.

Plus `appbar-settings`, a popup (right-click the tab bar chevron) with radio
options for which app bar buttons show, pane gaps, theme, panel width,
zoom and sounds.

## Screenshots

![Omarchy layout with the Docker Pro panel](docs/img/omarchy-docker-pro.jpg)

![Vitals and Processes panels](docs/img/omarchy-vitals.jpg)

## Reproducing this setup on a new machine

```sh
git clone https://github.com/sazardev/herdr-app-config-laptop
cd herdr-app-config-laptop
scripts/link.sh            # symlinks the config into ~/.config/herdr-app
scripts/check-all.sh       # JSON, shared ui.js copies, every mod loads
```

`link.sh` keeps a backup of the previous home, never touches the
machine-local `keys.json` (unless `--keys`) or the Cloudflare token,
and installs the Omarchy theme watcher service.

## Documentation

Start at [`docs/README.md`](docs/README.md).
