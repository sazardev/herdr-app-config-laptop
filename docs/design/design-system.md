# Design system

The look of every personal panel mod. The source of truth is the `ui.js`
copied into each mod (see [ADR-0002](../adr/0002-shared-ui-kit-copied-per-mod.md));
this document explains the rules behind it.

The reference is the Omarchy sidebar: a dark, quiet surface, one accent
(amber `#f2c84b` in the dark theme), dim headings, no card borders, and a
single type scale.

## Tokens

### Type scale (`size`)

| Token | px | Used for |
|---|---|---|
| `row` | 12.5 | The main line of a row (name, title) |
| `second` | 11.5 | Values and secondary lines |
| `head` | 11 | Section headings (medium weight, `dim`) |
| `meta` | 10.5 | Asides, tags, counts, timestamps |
| `micro` | 10 | The smallest detail (ids, paths, log tags) |

The header title uses `row` at `font_medium`; nothing in a panel is larger
except the slider block's sink name, which is `row` + `font_medium`.

### Colors (from the theme, never hardcoded)

| Role | Theme name | Used for |
|---|---|---|
| Text | `foreground` | Primary values, names |
| Secondary | `muted` | Labels, secondary text |
| Meta | `dim` | Headings, asides, timestamps, icons |
| Interactive | `accent` | Bars, the default mark, links, focus |
| Hover | `hover` | Row hover background |
| Selected | `selected` | Active pill, expanded card, pressed chip |
| Surface | `surface` | An expanded card (only place a fill is used) |
| Status | `ansi2` ok · `ansi3` warn · `ansi1` error · `ansi6` info · `ansi4` files · `blocked`/`working`/`done` where the theme names them |

One rule: color carries meaning. A dot is green only when something is up,
amber only when something needs attention.

### Metrics

| Thing | Value |
|---|---|
| Header height | 36 px, `px(8)`, gap 7 |
| Section heading | 24 px, title 11 medium `dim`, aside `meta` `dim` |
| Row | 28 px, `px(8)`, rounded 7, hover `bg(hover)` |
| Metric line | 20 px, label left (gives way), value right (never) |
| Usage bar | 4 px tall, rounded 2, track `border`, fill `tone()` |
| Chip / pill | 20 px, `px(6)`, rounded 4, `meta` |
| Icon button | 24 px square, rounded 6 |
| Status dot | 6 px, rounded 3 |
| Icon | 13–14 px, `dim` |
| Section gap | 12 px |
| Scrollbar | `overflow_y_scrollbar().mode("hover")` |

### Thresholds

`tone(t, pct, warn = 75, danger = 90)` returns `accent` below `warn`,
`ansi3` from `warn`, `ansi1` from `danger`. Used by every bar (disk, memory,
CPU sparks) so the same percentage looks the same in every panel.

## Components

All in `ui.js`:

- `head(t, { icon, title, aside, buttons, tint })` — the panel header.
  `tint: false` draws a full-color image (`image()`) instead of a tinted `svg()`.
- `iconButton(t, id, glyph, label, action, busy)` — square icon button.
- `section(t, title, aside, extra)` — dim heading with optional right side.
- `metric(t, label, value, color)` — one label/value line.
- `bar(t, pct, color)` / `tone(t, pct)` / `dot(t, color)` / `tag(t, text, color)`.
- `chip(t, id, label, action, on, danger)` — flat pill toggle.
- `empty(t, text)` / `loading(t, text)` / `errorBox(t, title, message, actions)`.
- `body(id)` — the scrollable body every panel uses.
- `searchField(t, state)` / `matches(filter, …fields)` / `panelShown(id)` — the
  filter field, its matching, and the check that keeps a hidden panel's
  polling timer idle.

## Layout rules

1. **No borders, no dividers.** Separation comes from spacing, headings and
   hover/selected fills. The only line in a panel is a usage bar.
2. **Everything truncates.** Any text in a flexible slot lives in
   `.flex_1().min_w(0).truncate()` and gets a `.tooltip()` with the full text.
   Fixed values are `.flex_none()`.
3. **Rows are the unit.** A row is 28 px and hoverable when it does something.
   Two-line rows (containers, peers) are ~36 px: 20 px title line + 16 px detail.
4. **Children are elements or strings.** Never `null`/numbers: use `.when()` or
   `.children([])` for optional content.
5. **Ids are stable and unique** per interactive element (`port-kill-8080-1234`).
6. **Expanded content stops propagation** on its own controls so the parent row
   does not toggle.
7. **Counts go in the header aside** (`Workers 13`), not in a separate line.

## Responsive

`NARROW = 330` logical px. Each panel reads its own width with
`.on_size_change()` and divides by `settings().zoom`.

Below the breakpoint a panel drops its secondary columns, never its primary
information:

- bars and sparklines (workers, docker, disk entries)
- secondary text columns (bind addresses, branches, timestamps, OS, relay)
- extra chips (audio ±), keeping the essential action (mute, ping, copy).

The sidebar is resizable 280–900 px; everything must be correct at 280.
