# Operations

How to live with this setup: credentials, adding a panel, verifying, and
fixing what breaks.

## The app home

Everything is under `~/.config/herdr-app/`. Commands run from there unless
noted:

```sh
herdr-app status            # what is on screen: layout, focus, overlays, errors
herdr-app ls                # spaces, tabs, terminals
herdr-app commands          # every command with its arguments
herdr-app do <command> …    # run one
herdr-app check mods/<m>    # load a mod once and validate it
herdr-app shot out.png      # save the current window frame
```

## Cloudflare token

1. Open <https://dash.cloudflare.com/profile/api-tokens>.
2. *Create Token* → *Read all resources* (or a custom token with read
   permissions: Account Settings, Workers Scripts, Pages, Workers R2 Storage,
   D1, Workers KV Storage, Workers AI, Vectorize, Account Analytics, Zone,
   Zone Analytics).
3. Paste it in the Cloudflare panel's setup screen, or write
   `~/.config/herdr-app/cloudflare.json`:

   ```json
   { "api_token": "…", "account_id": "92b877a97b5acbd48f6d7dcf60129130" }
   ```

   `account_id` is optional (the first visible account is used).
4. `chmod 600 ~/.config/herdr-app/cloudflare.json`, and on a fresh clone add
   `cloudflare.json` to `.git/info/exclude`.

The Cloudflare and Cloudflare deploys mods share this file.

## Adding a new panel mod

1. Create `mods/<name>/` with `mod.json`
   (`{ "place": "none", "title": "…", "focusable": true }`), `main.js`,
   `ui.js` (copy from any sibling), and an `icon.svg` (24×24,
   `stroke="currentColor"`, no fill). `place: "none"` keeps Herdr from
   docking a copy into the layout: mods open as panes now (ADR-0010).
2. Write the view following `docs/design/design-system.md`.
3. `herdr-app check mods/<name>` until it passes.
4. Add the toggle button to `mods/icon-tabs/main.js`: the id in
   `PLUGIN_IDS`, an entry in `PANEL_OPTS`, and a
   `.when(... panelButton(...))` line with its icon. For a Settings >
   Look switch, also declare an `appbar_<name>` option in
   `layouts/omarchy.json` (copy a sibling) and list it in
   `mods/appbar-settings/main.js`.
5. Add the palette entry to `PANELS` in `mods/palette-pro/main.js`.
6. No layout block: the button and the palette open the mod with
   `pane.split {direction: "right", mod}` and focus/close it afterwards.
7. Verify at runtime (below), then commit.

## Verifying a mod at runtime

`herdr-app check` validates the module, but rendering happens only in the app.
A render error appears in the panel as "could not be re-rendered; showing the
last version that worked" with a one-line reason.

Recipe (used throughout this repo's development):

```sh
herdr-app do pane.split --direction right --mod <name>
herdr-app shot /tmp/x.png
herdr-app do pane.close   # the split focused the new pane
herdr-app status   # errors must be []
```

Interactions (clicks, typing) cannot be driven from the shell. When a branch
must be exercised, it was opened temporarily from code (e.g. auto-expanding a
container), verified, and reverted.

## Common errors seen while building these mods

| Message | Cause | Fix |
|---|---|---|
| `value is not iterable` | `.children()` given one element instead of an array | `.child(x)` or `.children([x])` |
| `… expects an element, a string, or an entity` | `.child(null)` / a number | `.when(cond, …)` or `String(n)` |
| `cx.notify() is not allowed during the render phase` | calling a state-changing method from `render()` | move it to an event handler or `cx.spawn` |
| `module resolves outside the application directory` | importing from another mod folder | copy the module into the mod |
| Panel shows the old version | a `touch` did not reload it | save the file (real content change) |
| Panel shows the old version after editing through a symlink | the watcher misses changes made outside `~/.config/herdr-app/` and stack children stay alive | `herdr-app do app.restart` (terminals keep running) |

## Themes follow Omarchy

`themes/omarchy-dark.json` and `themes/omarchy.json` are generated from the
Omarchy Mecha Green palettes (`~/.config/omarchy/themes/mecha-green[-light]/colors.toml`)
by `scripts/sync-omarchy-theme.py`. After changing those palettes, run the
script and re-apply with `herdr-app do app.theme --name omarchy-dark`
(or `omarchy` for the light one). Chrome colors are fixed mixes of the
palette tokens; the script documents each recipe.

## Layout housekeeping

- `layouts/.state/` holds clicks (sizes, shown/hidden, active stack child).
  Never edit it by hand; a deliberate layout-file edit wins over a click on the
  same field.
- If a shipped mod file is edited, the next start moves it to `<name>-edited`
  and restores Herdr's copy. Clone before editing
  (`herdr-app do mod.clone --name <m> --as <mine>`).
- Backups of `layouts/omarchy.json` made during edits are in `/tmp`, not here.
