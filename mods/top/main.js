// Processes: the machine's busiest programs by CPU or memory, with a
// two-click kill. One `ps` round per refresh (top 200 by CPU), polling
// every 5 s while the panel is the one in front.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { exec, theme, checking, window, run, closeOverlay, props, settings } from "herdr";
import { head, iconButton, empty, loading, errorBox, body, foot, searchField, matches, chip, NARROW, panelShown, size } from "./ui.js";

const POLL = 5000;
const SCRIPT = "ps -eo pid=,%cpu=,%mem=,rss=,comm= --sort=-%cpu 2>/dev/null | head -n 200";

function parse(out) {
  const rows = [];
  for (const line of out.split("\n")) {
    const m = /^\s*(\d+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!m) continue;
    rows.push({ pid: Number(m[1]), cpu: Number(m[2]) || 0, mem: Number(m[3]) || 0, rssKb: Number(m[4]) || 0, name: m[5].trim() });
  }
  return rows;
}

const humanKb = (kb) => kb >= 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)} GB` : kb >= 1024 ? `${(kb / 1024).toFixed(kb >= 10 * 1024 ? 0 : 1)} MB` : `${kb} KB`;

export default class Top extends View {
  init(_props, cx) {
    this.rows = null;
    this.error = null;
    this.busy = false;
    this.armed = null; // pid: the second click kills
    this.note = null;
    this.copied = null;
    this.width = 368;
    this.filter = "";
    this.sort = localStorage.getItem("top.sort") ?? "cpu"; // cpu | mem
    this.search = InputState.new({ placeholder: "Filter processes…" });
    this.search.on("change", (_e, cx) => {
      this.filter = this.search.value();
      cx.notify();
    });
    if (checking()) return;
    this.load(cx);
    cx.timer.every(POLL, (cx) => {
      if (window()?.visible && (props()?.overlay || panelShown("top"))) this.load(cx);
    });
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", SCRIPT]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || "ps failed").trim().split("\n")[0]);
        if (r.stdout === this.lastRaw && this.rows) return; // nothing changed: no redraw
        this.lastRaw = r.stdout;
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

  arm(pid, cx) {
    if (this.armed === pid) {
      this.armed = null;
      this.kill(pid, cx);
      return;
    }
    this.armed = pid;
    cx.timer.after(3000, (cx) => {
      if (this.armed !== pid) return;
      this.armed = null;
      cx.notify();
    });
    cx.notify();
  }

  kill(pid, cx) {
    this.note = null;
    cx.spawn(async (cx) => {
      const r = await exec("kill", ["-TERM", String(pid)]).catch((e) => ({ code: 1, stderr: String(e), stdout: "" }));
      if (r.code !== 0) this.note = `Couldn't end pid ${pid}: ${(r.stderr || r.stdout).trim().split("\n")[0] || "no permission"}`;
      cx.timer.after(400, (cx) => this.load(cx));
      cx.notify();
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

  setSort(sort, cx) {
    if (this.sort === sort) return;
    this.sort = sort;
    localStorage.setItem("top.sort", sort);
    cx.notify();
  }

  killControl(t, r, cx) {
    if (r.pid <= 1) return div().w(16).flex_none();
    const armed = this.armed === r.pid;
    return div().id(`top-kill-${r.pid}`).h(20).px(5).flex_none().flex().items_center().rounded(5)
      .text_size(size.micro).cursor_pointer()
      .when(armed, (el) => el.bg(t.blocked).text_color(t.background).loop("opacity", { from: 0.65, to: 1, period: 700 }).child("kill")
        .on_click((_e, cx) => this.arm(r.pid, cx)))
      .when(!armed, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.blocked))
        .tooltip("End this process (click twice)")
        .on_click((_e, cx) => this.arm(r.pid, cx))
        .child(svg("mods/workspace-chrome/x.svg").size(10)));
  }

  row(t, r, cx) {
    const memText = `${r.mem.toFixed(1)}% · ${humanKb(r.rssKb)}`;
    return h_flex().id(`top-${r.pid}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.copy(`${r.name} pid ${r.pid} ${r.cpu.toFixed(1)}%cpu ${r.mem.toFixed(1)}%mem`, cx);
      })
      .child(div().flex_1().min_w(0).truncate().text_size(size.row).font_medium()
        .tooltip(`${r.name} · pid ${r.pid}\nRight-click to copy`).child(r.name))
      .child(div().flex_none().text_size(size.meta)
        .text_color(r.cpu >= 90 ? t.ansi1 : r.cpu >= 75 ? t.ansi3 : t.muted)
        .tooltip("CPU").child(`${r.cpu.toFixed(1)}%`))
      .when(!this.narrow, (el) => el.child(div().flex_none().text_size(size.micro).text_color(t.dim)
        .tooltip(`Memory: ${memText}`).child(memText)))
      .child(div().flex_none().text_size(size.meta).text_color(t.dim).child(String(r.pid)))
      .child(this.killControl(t, r, cx));
  }

  render(cx) {
    const t = theme();
    this.narrow = this.width / (settings().zoom || 1) < NARROW;
    const list = body("top-body").gap(1);
    if (this.error && !this.rows) {
      list.child(errorBox(t, "Couldn't read the processes", this.error,
        [iconButton(t, "top-retry", svg("mods/github/icons/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]));
    } else if (!this.rows) {
      list.child(loading(t, "Reading processes…"));
    } else {
      const shown = this.rows
        .filter((r) => matches(this.filter, r.name, r.pid))
        .sort((a, b) => this.sort === "mem" ? b.mem - a.mem || b.cpu - a.cpu : b.cpu - a.cpu || b.mem - a.mem);
      list
        .when(Boolean(this.note), (el) => el.child(div().px(8).py(2).text_size(11).text_color(t.blocked).child(this.note)))
        .when(shown.length === 0, (el) => el.child(empty(t, "Nothing matches the filter.")))
        .children(shown.map((r) => this.row(t, r, cx)));
    }
    return v_flex().id("top").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .child(head(t, {
        icon: "mods/top/icon.svg",
        title: "Processes",
        aside: this.rows ? String(this.rows.length) : "",
        buttons: [
          chip(t, "top-sort-cpu", "cpu", (_e, cx) => this.setSort("cpu", cx), this.sort === "cpu"),
          chip(t, "top-sort-mem", "mem", (_e, cx) => this.setSort("mem", cx), this.sort === "mem"),
          iconButton(t, "top-refresh", svg("mods/github/icons/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.busy),
        ],
      }))
      .when(Boolean(this.rows), (el) => el.child(searchField(t, this.search)))
      .child(list)
      .child(foot(t, this.rows ? `${this.rows.length} processes · top 200 by cpu` : "", this.copied));
  }
}
