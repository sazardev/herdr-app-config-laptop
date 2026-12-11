// Services: systemd units that failed (first, so they are seen) and the
// ones currently running. Click a row for a short `systemctl status`
// detail. One shell round per refresh, polling every 15 s while shown.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { exec, theme, checking, window, props } from "herdr";
import { head, iconButton, section, empty, loading, errorBox, body, foot, searchField, matches, dot, NARROW, panelShown, size } from "./ui.js";

const POLL = 15000;
const SCRIPT = `printf '@@failed\\n'; systemctl --failed --no-legend --no-pager 2>/dev/null
printf '@@running\\n'; systemctl list-units --type=service --state=running --no-legend --no-pager 2>/dev/null`;

function sectionOf(out, name) {
  return out.split(`@@${name}\n`)[1]?.split("\n@@")[0] ?? "";
}

// systemctl columns: UNIT LOAD ACTIVE SUB DESCRIPTION (description may wrap
// words). Failed units are prefixed with a ● marker; strip it first.
function parseUnits(text) {
  const rows = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^\s*[●○×]\s*/, "");
    const m = /^\s*(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!m) continue;
    rows.push({ unit: m[1], sub: m[4], desc: m[5].trim() });
  }
  return rows;
}

function parse(out) {
  return {
    failed: parseUnits(sectionOf(out, "failed")),
    running: parseUnits(sectionOf(out, "running")),
  };
}

const bare = (unit) => unit.replace(/\.service$/, "");

export default class Services extends View {
  init(_props, cx) {
    this.data = null;
    this.error = null;
    this.busy = false;
    this.selected = null; // unit with its detail open
    this.detail = null;
    this.width = 368;
    this.filter = "";
    this.copied = null;
    this.search = InputState.new({ placeholder: "Filter services…" });
    this.search.on("change", (_e, cx) => {
      this.filter = this.search.value();
      cx.notify();
    });
    if (checking()) return;
    this.load(cx);
    cx.timer.every(POLL, (cx) => {
      if (window()?.visible && (props()?.overlay || panelShown("services"))) this.load(cx);
    });
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", SCRIPT]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || "systemctl failed").trim().split("\n")[0]);
        if (r.stdout === this.lastRaw && this.data) return; // nothing changed: no redraw
        this.lastRaw = r.stdout;
        this.data = parse(r.stdout);
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  toggle(unit, cx) {
    if (this.selected === unit) {
      this.selected = null;
      this.detail = null;
      cx.notify();
      return;
    }
    this.selected = unit;
    this.detail = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("systemctl", ["status", unit, "--no-pager"]);
        this.detail = (r.stdout || r.stderr).split("\n").slice(0, 14);
      } catch {
        this.detail = ["Couldn't read the unit status."];
      }
      if (this.selected === unit) cx.notify();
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

  row(t, u, failed, cx) {
    const open = this.selected === u.unit;
    return v_flex().id(`svc-row-${u.unit}`).flex_none()
      .spring("height", { response: 210, damping: 1 })
      .child(h_flex().id(`svc-${u.unit}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7)
        .when(open, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover)).cursor_pointer()
        .tooltip(`${u.unit}\nClick for status · right-click to copy`)
        .on_click((_e, cx) => this.toggle(u.unit, cx))
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          this.copy(u.unit, cx);
        })
        .child(dot(t, failed ? t.blocked : t.ansi2))
        .child(div().flex_1().min_w(0).truncate().text_size(size.row).font_medium()
          .tooltip(u.desc || u.unit).child(bare(u.unit)))
        .when(failed, (el) => el.child(div().flex_none().text_size(size.micro).text_color(t.blocked).child("failed"))))
      .when(open, (el) => el.child(v_flex().mx(8).mb(6).px(8).py(6).gap(1).rounded(6).bg(t.surface)
        .children((this.detail ?? ["Reading…"]).map((line, i) =>
          div().id(`svc-detail-${i}`).flex_none().truncate().text_size(size.micro).font_family("monospace")
            .text_color(t.muted).tooltip(line || " ").child(line || " ")))));
  }

  group(t, title, aside, rows, failed, cx) {
    if (!rows.length) return div();
    return v_flex().flex_none().gap(2)
      .child(section(t, title, aside))
      .children(rows.map((u) => this.row(t, u, failed, cx)));
  }

  render(cx) {
    const t = theme();
    this.narrow = this.width < NARROW;
    const list = body("services-body");
    if (this.error && !this.data) {
      list.child(errorBox(t, "Couldn't read the services", this.error,
        [iconButton(t, "services-retry", svg("mods/github/icons/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]));
    } else if (!this.data) {
      list.child(loading(t, "Reading services…"));
    } else {
      const failed = this.data.failed.filter((u) => matches(this.filter, u.unit, u.desc));
      const running = this.data.running.filter((u) => matches(this.filter, u.unit, u.desc));
      list.child(v_flex().px(8).gap(12).children([
        this.group(t, "Failed", failed.length ? String(failed.length) : "", failed, true, cx),
        this.group(t, "Running", String(this.data.running.length),
          running, false, cx),
        ...(failed.length === 0 && running.length === 0
          ? [empty(t, this.data.running.length || this.data.failed.length ? "Nothing matches the filter." : "No services reported.")]
          : []),
      ]));
    }
    const failedCount = this.data?.failed.length ?? 0;
    return v_flex().id("services").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .child(head(t, {
        icon: "mods/services/icon.svg",
        title: "Services",
        aside: this.data ? (failedCount ? `${failedCount} failed` : `${this.data.running.length} running`) : "",
        buttons: [
          iconButton(t, "services-refresh", svg("mods/github/icons/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.busy),
        ],
      }))
      .when(Boolean(this.data), (el) => el.child(searchField(t, this.search)))
      .child(list)
      .child(foot(t, this.data ? `${this.data.running.length} running · ${failedCount} failed` : "", this.copied));
  }
}
