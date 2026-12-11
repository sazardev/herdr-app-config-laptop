# Changelog

## Unreleased

- Motion pass to display-rate fluidity: shared bars and both sparklines
  ride native springs (width/height, critically damped) instead of timed
  transitions, expandable rows in Services and Docker Pro spring their
  height instead of popping, the palette list glides with a spring on
  its rows' top when scrolling, and the app-bar button fold springs
  opacity as well as width. Animations stay native (no timers): loops
  and spins run only while drawn.
- Flat pass: every border, focus ring, shadow and gradient is gone from
  the Omarchy layout and the personal mods (pane frame, GitHub chips and
  buttons, segmented controls, palette input, bar tracks). Shipped
  Herdr mods and layouts keep their own look; the app rewrites them.
- Panel mods are panes now (ADR-0010, supersedes ADR-0001): the right
  sidebar stack (`panel-body`) is gone from `layouts/omarchy.json` and
  panes get a border/focus frame (no app header bar: each mod draws its
  own title row).
  The app-bar buttons and the palette's Panel entries toggle a real
  pane — split right at the old panel width, focus where the tab
  already has it, close when focused — so mods split, zoom, swap,
  resize, drag by the grip and take `pane.go`/`pane.close` like
  terminals, several at once, kept per tab. Mods declare
  `"focusable": true`; polling gates (`panelShown`, plus `github`,
  `git-panel`, `docker`) count a pane copy as shown only in the shown
  tab; close buttons close the
  pane. The app-bar settings popup loses "Panel width".
- `cmdhelp` overlay (`ctrl-shift-h`, or "Help: all commands & shortcuts"
  in the palette): every Herdr command with its arguments, bound keys
  and description in one searchable screen; Enter copies the
  `herdr-app do …` invocation.
- Polish pass on the mods that were off-system: GitHub's type sizes now
  follow the shared scale (headers, blankslate, buttons, reading view),
  the Git graph's ref pills are soft tints instead of bordered chips,
  panel titles truncate with tooltips in the shared header, and the
  palette rows sit on the same type scale.

## v0.4.0

- Docker (simple panel): fixed the result check (`exit_code` → `code`), which
  made every call throw and the panel dump raw command output as an error.
  `docker ps` now asks only for the fields the panel shows instead of
  `{{json .}}` (which embeds the full compose Labels map), calls go through
  `sh -c` like Docker Pro, and errors are shown capped to one short line.
- GitHub: on dark themes the primary button is warm amber with dark text
  (the Omarchy accent family) instead of GitHub green; state colors stay
  Primer. Light themes keep the green primary button.
- Coherence pass: Vitals now uses the shared `ui.js` (36 px header, thin
  bars, footer, polls only while shown) instead of its own one-off chrome.
  The simple Docker panel's header, tabs, rows and type sizes now follow
  the same scale, running rows hide the image column so names never
  truncate, and the Git panel's header and sections match the shared look.
- Sidebar: Spaces gets a fixed height and Agents sits directly below it
  instead of floating in the middle of the leftover space.
- Fixed invisible buttons: every refresh button pointed at
  `mods/workspace-chrome/refresh.svg`, which does not exist; they now use
  `mods/github/icons/refresh.svg`. The Git panel's discard (`undo.svg`)
  asset moved into `mods/git-panel/icons/` for the same reason.
- Themes are generated now: `scripts/sync-omarchy-theme.py` derives
  `themes/omarchy-dark.json` and `themes/omarchy.json` from the Omarchy
  Mecha Green `colors.toml` palettes instead of hand-edited copies.
- The config popup (right-click the fold chevron) grew a Look section:
  pane gaps, theme picker and panel width, next to the app bar toggles.
- New panels: **Processes** (busiest programs, cpu/mem sort, two-click
  kill), **Services** (failed first, then running, expandable status)
  and **Updates** (pacman packages with newer versions). Each has its
  own app bar switch like the others.
- Command palette pro (`mods/palette-pro`, `ctrl-shift-p`): the frame
  palette as a personal mod, boosted with `Panel: …` entries for every
  sidebar panel (with icons), hover selection sync, Home/End and a
  12-row list.
- New panels: **Clipboard** (Omarchy history, click to copy back),
  **Notes** (one-line captures to `~/Notes/herdr/`) and **AI usage**
  (Claude plan windows from the local limits cache).
- Omarchy auto-sync: a systemd user service
  (`scripts/watch-omarchy-theme.sh`, installed by `scripts/link.sh`)
  regenerates the Herdr themes and reapplies the matching one whenever
  the Omarchy theme changes.
- Config popup gains Zoom and Sounds chips; the agents list gains
  All/Blocked/Working/Idle filter chips; the palette gains Quick
  actions (new space running OpenCode/Claude/Grok, configure popup).
- Bootstrap and checks: `scripts/link.sh` reproduces the whole setup
  on a new machine (links, backup, service install) and
  `scripts/check-all.sh` verifies JSON, the shared `ui.js` copies,
  that every mod loads, and that every referenced icon exists.
- Docs: specs for GitHub, Vitals, Git, Docker, palette-pro and the new
  panels; README screenshots.

## v0.3.0

- Sidebar: the Spaces and Agents headings are gone (the “N need you” count
  still shows when agents are blocked), and the lists sit closer to the top.
- The Sessions button can be put away: a new **Sessions button** option in
  Settings > Look and the App bar options popup shows or hides it. The
  Sessions mod keeps tracking and auto-restoring while hidden.
- settings.json turns the window buttons off.

## v0.2.1

- Docs: the Sessions spec records the detailed verification (real persisted
  sessions, layout shape, the restore logic cases, and what still needs a
  real restart).

## v0.2.0

- **Sessions** mod in the app bar: remembers the open agent sessions
  (opencode, Claude, …) per space, tab and folder and restores them after a
  restart by typing the resume command into the same terminal (or opening a
  tab), with an optional auto-restore.
- Performance: a panel polls only while it is the one in front (the column is
  shown and it is the stack's active child; overlays count as shown), and
  Ports, Repo health, Disk, Tailscale and Audio skip the redraw when their
  command output is unchanged. The Disk folder cache is capped at 16 folders.
- More speed: Docker only samples `stats` (about a second) when the containers
  view is open and something runs, and `system df` every fifth round; Repo
  health reads each repo with two git calls instead of four
  (`status --porcelain=v2 --branch`).
- **App bar options** popup (`appbar-settings`): real radio groups (Show /
  Hide) for every app bar button, writing the same layout options as
  Settings > Look. Opened by right-clicking the fold chevron or from the
  command palette.
- App bar switches in Settings > Look (from the Omarchy layout's options):
  show the panel buttons, the window buttons, and **one switch per panel
  button** (Files, Changes, Git, GitHub, Vitals, Docker, Cloudflare, Ports,
  Repos, Deploys, Docker Pro, Audio, Tailscale, Disk). The chevron still folds
  the panel strip.
- Ports: sort chips in the header (`port` / `name`), remembered.
- Disk: copy the current path and open a terminal in it, from the Folders
  heading.
- Docker Pro: Pause / Unpause for running containers, and the container ID is
  a copyable detail row.
- Cloudflare: right-click a Worker, R2 bucket, KV namespace or Vectorize index
  to copy its name (footer confirms).

## v0.1.1

- The panel buttons in the tab bar fold away behind a small chevron on the
  right (`icon-tabs`), with a spring fold; the choice is remembered.
- Native motion where it helps: usage bars slide to their value, the
  Cloudflare traffic chart and Docker CPU sparks breathe when data changes,
  the loading screen has a breathing label, animated dots and an indeterminate
  line, armed (dangerous) actions and pings pulse. All of it is declarative
  (no timers), so it costs no CPU when idle.
- Every panel has the same quiet footer line (a count on the left, a short
  confirmation such as "Copied" on the right).
- Right-click copies the key value of a row in Ports (socket), Repo health
  (path), Deploys (name), Docker Pro (container), Tailscale (IP) and Disk
  (path).
- Search field in Ports, Repo health, Deploys, Tailscale and Disk (one
  `searchField` in the kit).

## v0.1.0

First release of the personal panel mods, all in the right sidebar of the
Omarchy layout.

### New mods

- **Cloudflare** (`cloudflare`): account, zone traffic (24 h / 7 d / 30 d),
  Workers, Pages, R2, D1, KV and Vectorize, read-only through a local API
  token.
- **Cloudflare deploys** (`cf-deploys`): the latest Worker and Pages
  deployments, newest first.
- **Ports** (`ports`): listening sockets with their owner and a two-click
  kill.
- **Repo health** (`repo-health`): every git repo under a folder with branch,
  ahead/behind, changed files and last commit; click opens its space.
- **Docker Pro** (`docker-pro`): usage, containers with live stats and
  history, inspect, logs (tail choice, copy, per-line copy), start/stop/
  restart, shell, images, volumes, networks.
- **Audio** (`audio`): PipeWire output with a volume slider, sinks, per-app
  streams and cliamp integration.
- **Tailscale** (`tailscale`): this machine, exit node, peers with ping and
  copy.
- **Disk** (`disk`): filesystems, swap, device tree, btrfs layout and a `du`
  folder browser.

### Design

- One shared `ui.js` per mod: a single type scale, 28 px rows, dim headings,
  no card borders, common empty/loading/error states.
- Responsive: every panel reads its width and drops secondary columns below
  330 logical px.

### Infrastructure

- `VERSION` (0.1.0), this changelog, and the `docs/` tree (design system,
  per-mod specs, ADRs, operations, agent conventions).
- Panel buttons in `icon-tabs`; the new blocks in `layouts/omarchy.json`.
