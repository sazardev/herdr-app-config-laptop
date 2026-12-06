# Spec: Sessions

**Title:** Sessions · **Mod id:** `sessions` · **Folder:** `mods/sessions/`

Remembers the agent sessions that were open (opencode, Claude, …), per space,
tab and folder, and brings them back after a restart: the resume command is
typed into the same terminal, or a tab is opened when it is gone.

It is the first personal mod that does not live in the right panel: it sits in
the app bar (a 30 px block at the left of the tab row) so it starts with the
window, before the panel is ever shown, and can restore sessions right at
startup.

## Files

`main.js`, `mod.json` (`{ "place": "none", "title": "Sessions" }`),
`icon.svg`, `ui.js` (the shared look).

## Data

Live, from the mod API: `agents()` (address, space, tab, app, program, title),
`panes()` (terminal → cwd), `spaces()`, `knownAgents()` (the launch command per
agent, to know how each starts), `props()` and `hc()` (herdr-core commands).

## Persistence

| Where | Key | Content |
|---|---|---|
| `localStorage` (`data/sessions/store.json`) | `sessions` | `{ at: epoch ms, items: [{ terminal, space, spaceName, tab, tabName, key, app, title, folder }] }` |
| `localStorage` | `sessions.auto` | `"0"` disables auto-restore (default on) |

The snapshot is rewritten whenever the set of agent sessions changes (every
5 s at most), so it always describes the last known state. It is loaded once
at start as `previous` and never overwritten in memory, so the pre-restart
state stays available during the whole run.

## Restore

`restorable()` = saved items whose terminal has no agent running now and that
were not restored in this run.

For each item:

1. If its terminal still exists **and runs a shell** (what a reboot leaves),
   the resume command is sent with `hc send <terminal> "<command>"` (it is
   pasted and submitted with Enter). Same tab, same folder.
2. Otherwise a tab is opened (`tab.new`, `focus: false`) in the saved space
   with the command as argv, or a space (`space.new`) if the space is gone.

Resume commands: `RESUME = { opencode: ["--continue"], claude: ["--continue"] }`
on top of the agent's own launch command (`knownAgents().run`, else the
program key). Other agents relaunch without a resume flag.

Auto-restore: once per run, only if `sessions.auto` is on and the saved
snapshot is older than 10 minutes (a reboot takes longer; a terminal killed
during the same run is not reopened behind the person's back).

## Looks

- **App bar**: a 14 px history icon, dim, with the count in accent when
  something can be restored.
- **Popup** (click, 320×360): "Sessions", a `restore on start` chip, a
  `restore all` chip when there are items; one 32 px row per session (app dot,
  folder name, title/terminal, agent tag, `restore` chip); a footer with the
  snapshot age and `done`.

## Failure modes

- Bad JSON in the store → treated as no previous snapshot.
- `hc send` fails → the item stays in the list and a note shows the reason.
- An opencode/claude that cannot resume prints its own error in the terminal.

## Verification

- `herdr-app check mods/sessions`: passes.
- The store filled with the real running sessions: 7 items with their space,
  tab, folder and title (opencode agents in `~/Projects/sazardev`,
  `~/.config/herdr-app`, `~/melinoe`, `~/Projects/sazardev-notes`, …).
- The layout check: the app bar is a `row` of `["sessions", "tabs"]`, 46 px,
  `resizable: false`, `window_drag` on the row, and the layout root has only
  `sidebar` and `work`.
- The restore logic ran in node with the exact functions, 7 cases: nothing to
  restore when every session is live, already-restored items excluded, no
  previous snapshot, `opencode --continue`, `claude --continue`, an unknown
  agent relaunching as is, and an agent missing from `knownAgents` using its
  key.
- `hc send <terminal> <text>` is "pasted, then submitted with Enter" (its
  `--help`), and a terminal keeps its address across a restart: that is the
  resume mechanism.
- Not verified: a real restore needs a reboot or a closed terminal with a
  live session, and a live screenshot of the popup needs the Herdr window.
  Both were left for the next real restart.
