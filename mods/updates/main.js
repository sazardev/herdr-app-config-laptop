// Updates: Arch packages with a newer version available (`checkupdates`,
// falling back to `pacman -Qu`). Checking can take a few seconds, so it
// runs on open and on refresh only — no polling.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { exec, theme, checking, settings } from "herdr";
import { head, iconButton, empty, loading, errorBox, body, foot, searchField, matches, NARROW, size } from "./ui.js";

const SCRIPT = "command -v checkupdates >/dev/null 2>&1 && checkupdates 2>/dev/null || pacman -Qu 2>/dev/null";

// Lines: `name old-version -> new-version` (extra repo column tolerated).
function parse(out) {
  const rows = [];
  for (const line of out.split("\n")) {
    const m = /^(\S+)\s+(\S+)\s+->\s+(\S+)/.exec(line.trim());
    if (!m) continue;
    rows.push({ name: m[1], from: m[2], to: m[3] });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

export default class Updates extends View {
  init(_props, cx) {
    this.rows = null;
    this.error = null;
    this.busy = false;
    this.copied = null;
    this.width = 368;
    this.filter = "";
    this.search = InputState.new({ placeholder: "Filter packages…" });
    this.search.on("change", (_e, cx) => {
      this.filter = this.search.value();
      cx.notify();
    });
    if (checking()) return;
    this.load(cx);
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", SCRIPT], { timeout: 120000 });
        if (r.code !== 0 && !r.stdout.trim()) throw new Error((r.stderr || "pacman failed").trim().split("\n")[0]);
        this.rows = parse(r.stdout);
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  copy(text, cx) {
    cx.write_to_clipboard(text);
    this.copied = "Copied";
    cx.timer.after(1200, (cx) => {
      if (!this.copied) return;
      this.copied = null;
      cx.notify();
    });
    cx.notify();
  }

  row(t, r, cx) {
    const transition = `${r.from} → ${r.to}`;
    return h_flex().id(`upd-${r.name}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.copy(r.name, cx);
      })
      .child(div().flex_none().text_size(size.row).font_medium()
        .tooltip(`${r.name}\nRight-click to copy`).child(r.name))
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(size.micro).text_color(t.dim)
        .tooltip(transition).child(transition));
  }

  render(cx) {
    const t = theme();
    this.narrow = this.width / (settings().zoom || 1) < NARROW;
    const list = body("updates-body").gap(1);
    if (this.error && !this.rows) {
      list.child(errorBox(t, "Couldn't check for updates", this.error,
        [iconButton(t, "updates-retry", svg("mods/github/icons/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]));
    } else if (!this.rows) {
      list.child(loading(t, "Checking for updates…"));
    } else {
      const shown = this.rows.filter((r) => matches(this.filter, r.name, r.from, r.to));
      list
        .when(this.rows.length === 0, (el) => el.child(empty(t, "Everything is up to date.")))
        .when(this.rows.length > 0 && shown.length === 0, (el) => el.child(empty(t, "Nothing matches the filter.")))
        .children(shown.map((r) => this.row(t, r, cx)));
    }
    return v_flex().id("updates").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .child(head(t, {
        icon: "mods/updates/icon.svg",
        title: "Updates",
        aside: this.rows ? String(this.rows.length) : "",
        buttons: [
          iconButton(t, "updates-refresh", svg("mods/github/icons/refresh.svg").size(13), "Check again", (_e, cx) => this.load(cx), this.busy),
        ],
      }))
      .when(Boolean(this.rows), (el) => el.child(searchField(t, this.search)))
      .child(list)
      .child(foot(t, this.rows ? `${this.rows.length} available · pacman` : "", this.copied));
  }
}
