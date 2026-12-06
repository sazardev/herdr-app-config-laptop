// Ports: every listening socket on this machine, who owns it, and a
// two-click kill. It refreshes while the window is visible and stays quiet
// otherwise.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { exec, theme, checking, window, run, closeOverlay, props, settings } from "herdr";
import { head, iconButton, empty, loading, errorBox, body, foot, searchField, matches, chip, NARROW, panelShown, size } from "./ui.js";

const POLL = 10000;

// `ss -H -ltunp` lines: [proto] State Recv-Q Send-Q Local Peer [users:...]
// The protocol prefix and the process column come and go with the flags and
// permissions, so the local address is found by its shape (`…:port`), not by
// position. Several sockets (v4, v6, tcp, udp) and processes can share a
// port: one row per port and process, with every address kept for the tooltip.
function parse(out) {
  const byKey = new Map();
  for (const line of out.split("\n")) {
    if (!line.trim()) continue;
    const cut = line.indexOf("users:");
    const fields = (cut >= 0 ? line.slice(0, cut) : line).trim().split(/\s+/);
    const at = fields.findIndex((f) => /:\d+$/.test(f));
    if (at < 0) continue;
    const local = fields[at];
    const port = Number(/:(\d+)$/.exec(local)?.[1]);
    if (!Number.isFinite(port)) continue;
    const addr = local.slice(0, local.lastIndexOf(":")).replace(/^\[|\]$/g, "").replace(/%.*$/, "");
    const users = cut >= 0 ? /users:\(\((.*)\)\)/.exec(line)?.[1] ?? "" : "";
    const entries = users ? users.split(/\),\(/) : [""];
    for (const entry of entries) {
      const name = /^"([^"]+)"/.exec(entry)?.[1] ?? "?";
      const pid = Number(/pid=(\d+)/.exec(entry)?.[1]) || null;
      const key = `${port}|${pid ?? name}`;
      const row = byKey.get(key) ?? { port, pid, name, addrs: new Set() };
      row.addrs.add(addr);
      byKey.set(key, row);
    }
  }
  return [...byKey.values()].sort((a, b) => a.port - b.port || a.name.localeCompare(b.name));
}

export default class Ports extends View {
  init(_props, cx) {
    this.rows = null;
    this.error = null;
    this.busy = false;
    this.armed = null; // { pid, at }: the second click kills
    this.note = null;
    this.copied = null;
    this.width = 368;
    this.filter = "";
    this.sort = localStorage.getItem("ports.sort") ?? "port"; // port | name
    this.search = InputState.new({ placeholder: "Filter ports or processes…" });
    this.search.on("change", (_e, cx) => {
      this.filter = this.search.value();
      cx.notify();
    });
    if (checking()) return;
    this.load(cx);
    cx.timer.every(POLL, (cx) => {
      if (window()?.visible && (props()?.overlay || panelShown("ports"))) this.load(cx);
    });
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("ss", ["-H", "-ltunp"]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || "ss failed").trim().split("\n")[0]);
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
    if (this.armed?.pid === pid) {
      this.armed = null;
      this.kill(pid, cx);
      return;
    }
    this.armed = { pid, at: Date.now() };
    cx.timer.after(3000, (cx) => {
      if (this.armed?.pid !== pid) return;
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

  hide() {
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    else run("layout.hide", { id: "panel" });
  }

  // Right-click a row to copy it; the footer says so for a moment.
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
    localStorage.setItem("ports.sort", sort);
    cx.notify();
  }

  killControl(t, row, cx) {
    if (!row.pid) return div().w(16).flex_none();
    const armed = this.armed?.pid === row.pid;
    return div().id(`port-kill-${row.port}-${row.pid}`).h(20).px(5).flex_none().flex().items_center().rounded(5)
      .text_size(size.micro).cursor_pointer()
      .when(armed, (el) => el.bg(t.blocked).text_color(t.background).loop("opacity", { from: 0.65, to: 1, period: 700 }).child("kill")
        .on_click((_e, cx) => this.arm(row.pid, cx)))
      .when(!armed, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.blocked))
        .tooltip("End this process (click twice)")
        .on_click((_e, cx) => this.arm(row.pid, cx))
        .child(svg("mods/workspace-chrome/x.svg").size(10)));
  }

  row(t, r, cx) {
    const where = [...r.addrs].join(", ");
    return h_flex().id(`port-${r.port}-${r.pid ?? r.name}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.copy(`${r.name} :${r.port} ${r.pid ? `pid ${r.pid} ` : ""}${where}`, cx);
      })
      .child(div().w(42).flex_none().text_size(12).font_medium().child(`:${r.port}`))
      .child(div().flex_1().min_w(0).truncate().text_size(size.row).text_color(t.muted)
        .tooltip(`${r.name}${r.pid ? ` · pid ${r.pid}` : ""} · ${where}\nRight-click to copy`).child(r.name))
      .when(!this.narrow, (el) => el.child(div().flex_none().max_w(96).truncate().text_size(size.micro)
        .text_color(t.dim).tooltip(where).child(where)))
      .child(div().flex_none().text_size(size.meta).text_color(t.dim).child(r.pid ? String(r.pid) : "?"))
      .child(this.killControl(t, r, cx));
  }

  render(cx) {
    const t = theme();
    this.narrow = this.width / (settings().zoom || 1) < NARROW;
    const list = body("ports-body").gap(1);
    if (this.error && !this.rows) {
      list.child(errorBox(t, "Couldn't read the sockets", this.error,
        [iconButton(t, "ports-retry", svg("mods/workspace-chrome/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]));
    } else if (!this.rows) {
      list.child(loading(t, "Reading listening sockets…"));
    } else {
      const shown = this.rows
        .filter((r) => matches(this.filter, r.name, r.port, [...r.addrs].join(" ")))
        .sort((a, b) => this.sort === "name" ? a.name.localeCompare(b.name) || a.port - b.port : a.port - b.port || a.name.localeCompare(b.name));
      list
        .when(Boolean(this.note), (el) => el.child(div().px(8).py(2).text_size(11).text_color(t.blocked).child(this.note)))
        .when(this.rows.length === 0, (el) => el.child(empty(t, "Nothing is listening.")))
        .when(this.rows.length > 0 && shown.length === 0, (el) => el.child(empty(t, "Nothing matches the filter.")))
        .children(shown.map((r) => this.row(t, r, cx)));
    }
    return v_flex().id("ports").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .child(head(t, {
        icon: "mods/ports/icon.svg",
        title: "Ports",
        aside: this.rows ? String(this.rows.length) : "",
        buttons: [
          chip(t, "ports-sort-port", "port", (_e, cx) => this.setSort("port", cx), this.sort === "port"),
          chip(t, "ports-sort-name", "name", (_e, cx) => this.setSort("name", cx), this.sort === "name"),
          iconButton(t, "ports-refresh", svg("mods/workspace-chrome/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.busy),
        ],
      }))
      .when(Boolean(this.rows), (el) => el.child(searchField(t, this.search)))
      .child(list)
      .child(foot(t, this.rows ? `${this.rows.length} sockets` : "", this.copied));
  }
}
