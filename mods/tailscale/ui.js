// Shared look for this panel mod: the Omarchy sidebar's language (13/12.5/11
// type, 28 px rows, rounded(7) hovers, dim headings, no card borders). Every
// helper is stateless: it takes the theme and returns an element, so the mod
// keeps its own data, actions and state. The same file lives in each of the
// panel mods (a mod can only import from its own folder).

import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { layout, panes, props, run, spaces } from "herdr";

// Below this width a panel drops its secondary columns (bars, extra text).
export const NARROW = 330;

// One type scale for every panel.
export const size = {
  row: 12.5, // the main line of a row
  second: 11.5, // values and secondary lines
  head: 11, // section headings
  meta: 10.5, // asides, tags, counts
  micro: 10, // the smallest detail (ids, paths)
};

function findNode(node, want) {
  if (!node || typeof node !== "object") return null;
  if (node.id === want) return node;
  for (const child of node.children ?? []) {
    const hit = findNode(child, want);
    if (hit) return hit;
  }
  return null;
}

/** The shown tab's id, or null when no space is shown. */
function shownTabId() {
  return spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id ?? null;
}

/**
 * This mod's pane in the shown tab, if any. A pane copy is not told its own
 * pane id (props are only what the split was given), so copies identify by
 * mod + shown tab: exact while the mod is open once, and the visible copy
 * is always in the shown tab.
 */
function ownPane(id) {
  const tab = shownTabId();
  return tab ? panes().find((p) => p.tab === tab && p.mod === id) ?? null : null;
}

/** Close this mod's pane in the shown tab (its header ✕ keeps working too). */
export function closeOwnPane(id) {
  const pane = ownPane(id);
  if (pane) run("pane.close", { pane: pane.pane });
}

/** A panel header: icon, title, an aside, and icon buttons on the right.
 * Panes carry no app header in this layout, so the mod draws its own. */
export function head(t, { icon, title, aside, buttons = [], tint = true }) {
  return h_flex().h(36).flex_none().px(8).gap(7).items_center()
    .when(Boolean(icon), (el) => el.child(
      tint ? svg(icon).size(14).flex_none().text_color(t.dim) : image(icon).size(14).flex_none(),
    ))
    .child(div().flex_1().min_w(0).truncate().text_size(size.row).font_medium().tooltip(title).child(title))
    .when(Boolean(aside), (el) => el.child(div().flex_none().text_size(size.meta).text_color(t.dim).child(aside)))
    .child(div().flex_1())
    .children(buttons);
}

/** A small square icon button (24 px, rounded 6). */
export function iconButton(t, id, glyph, label, action, busy = false) {
  return h_flex().id(id).size(24).flex_none().items_center().justify_center().rounded(6)
    .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
    .accessibility_label(label).tooltip(label).on_click(action)
    .child(busy ? svg("mods/workspace-chrome/spinner.svg").size(13).text_color(t.accent).spin(900) : glyph);
}

/** A section heading: dim, medium, with an optional aside and right-side controls. */
export function section(t, title, aside, extra) {
  return h_flex().h(24).flex_none().items_center().gap(6)
    .child(div().flex_1().min_w(0).truncate().text_size(size.head).font_medium().text_color(t.dim).tooltip(title).child(title))
    .when(Boolean(aside), (el) => el.child(div().flex_none().text_size(size.meta).text_color(t.dim).child(aside)))
    .child(div().flex_1())
    .when(Boolean(extra), (el) => el.child(extra));
}

/** A label/value line: the label gives way, the value never does. */
export function metric(t, label, value, color) {
  return h_flex().h(20).items_center().gap(8)
    .child(div().flex_1().min_w(0).truncate().text_size(size.second).text_color(t.muted).child(label))
    .child(div().flex_none().max_w(190).truncate().text_size(size.second).text_color(color ?? t.foreground).child(value));
}

/** A thin usage bar; its fill slides when the value changes. */
export function bar(t, pct, color) {
  return div().flex_1().min_w(20).h(4).rounded(2).bg("#00000000").overflow_hidden()
    .child(div().h_full().w(`${Math.max(0, Math.min(100, pct))}%`).rounded(2).bg(color ?? t.accent)
      .transition("width", { duration: 260, easing: "ease-out" }));
}

/** green under warn, amber under danger, red above: the same thresholds everywhere. */
export function tone(t, pct, warn = 75, danger = 90) {
  return pct >= danger ? t.ansi1 : pct >= warn ? t.ansi3 : t.accent;
}

/** A small status dot. */
export function dot(t, color) {
  return div().size(6).flex_none().rounded(3).bg(color);
}

/** A tiny plain-text badge ("dangling", "exit", "internal"). */
export function tag(t, text, color) {
  return div().flex_none().text_size(size.micro).text_color(color ?? t.dim).child(text);
}

/** A flat pill button (range choices, tiny actions). */
export function chip(t, id, label, action, on = false, danger = false) {
  return h_flex().id(id).h(20).px(6).flex_none().items_center().rounded(4).text_size(size.meta).cursor_pointer()
    .when(on, (el) => el.bg(danger ? t.blocked : t.selected).text_color(danger ? t.background : t.foreground))
    .when(!on, (el) => el.bg(t.hover).text_color(t.muted).hover((s) => s.bg(t.selected).text_color(t.foreground)))
    .on_click(action)
    .child(label);
}

/** A quiet line for "nothing here". */
export function empty(t, text) {
  return div().px(8).py(2).text_size(size.second).text_color(t.dim).child(text);
}

/** The centered spinner while something is read for the first time: a spinning
 * mark, a breathing label, animated dots and an indeterminate progress line. */
export function loading(t, text) {
  return v_flex().flex_1().items_center().justify_center().gap(10).pt(20)
    .child(h_flex().gap(8).items_center()
      .child(svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.accent).spin(900))
      .child(div().text_size(size.second).text_color(t.muted).loop("opacity", { from: 0.55, to: 1, period: 1400 }).child(text))
      .child(div().text_size(12).text_color(t.dim).frames([".", "..", "...", "...."], 320)))
    .child(div().w(120).h(2).rounded(1).bg("#00000000").overflow_hidden()
      .child(div().h_full().w(8).rounded(1).bg(t.accent).loop("width", { from: 8, to: 120, period: 1300 })));
}

/** A failed read: what happened and what can be done about it. */
export function errorBox(t, title, message, actions = []) {
  return v_flex().px(8).py(4).gap(6)
    .child(div().text_size(size.row).font_medium().child(title))
    .child(div().text_size(size.second).line_height("16px").text_color(t.blocked).child(message))
    .when(actions.length > 0, (el) => el.child(h_flex().gap(4).children(actions)));
}

/** The small line at the bottom of a panel: what it is doing, and a count or a
 * short confirmation ("Copied") on the right. */
export function foot(t, left, right) {
  return h_flex().h(22).flex_none().px(8).gap(8).items_center().text_size(size.micro).text_color(t.dim)
    .child(div().flex_1().min_w(0).truncate().child(left ?? ""))
    .when(Boolean(right), (el) => el.child(div().flex_none().child(right)));
}

/** A filter field under a panel header, bound to an InputState the mod owns. */
export function searchField(t, state) {
  return h_flex().h(30).flex_none().px(8).items_center()
    .child(Input.new(state).flex_1().h(24).px(7).gap(5).items_center().rounded(6)
      .bg(t.hover).text_size(size.second).text_color(t.foreground));
}

/** Case-insensitive search over a few fields; an empty filter keeps everything. */
export function matches(filter, ...fields) {
  const q = (filter ?? "").trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => String(f ?? "").toLowerCase().includes(q));
}

/**
 * Whether this copy is the one in front. Mods keep living (and their timers
 * running) while hidden, so poll only when shown. Three shapes:
 * - a stack copy (older layouts): the panel column is shown and the stack's
 *   active child is `id`;
 * - a pane copy: a pane of this mod is in the shown tab (see ownPane) and no
 *   other pane of that tab is zoomed over it. A pane in a background tab
 *   counts as hidden, whichever copy asks;
 * - anything else (overlay copies): shown.
 */
export function panelShown(id) {
  const root = layout();
  const stack = findNode(root, "panel-body");
  if (stack?.children?.some((c) => c.content?.mod === id)) {
    const panel = findNode(root, "panel");
    if (panel && panel.hidden) return false;
    return !stack.active || stack.active === id;
  }
  const pane = ownPane(id);
  if (!pane) return !panes().some((p) => p.mod === id);
  return !panes().some((p) => p.tab === pane.tab && p.zoomed && p.pane !== pane.pane);
}

/** The scrollable body every panel uses. */
export function body(id) {
  return v_flex().id(id).flex_1().min_h(0).overflow_y_scrollbar().mode("hover").pb(8).gap(12);
}
