// Sessions: remembers the agent sessions (opencode, claude, …) that were open,
// per space, tab and folder, and brings them back after a restart: the resume
// command is typed into the same terminal (its address survives a reboot),
// or a tab is opened when the terminal is gone. It lives in the app bar so it
// starts with the window, before the panel is ever shown.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  agents, panes, spaces, hc, theme, checking, window, knownAgents,
  layoutOptions, openOverlay, closeOverlay, props, run,
} from "herdr";
import { chip, empty, dot, tag } from "./ui.js";

const KEY = "sessions";
const AUTO_KEY = "sessions.auto";
const POLL = 5000;
// A snapshot older than this is from a previous run (a reboot takes longer).
const STALE_MS = 10 * 60 * 1000;
// How each agent picks up where it was; anything else relaunches as is.
const RESUME = { opencode: ["--continue"], claude: ["--continue"] };

const ago = (ms) => {
  const s = (Date.now() - ms) / 1000;
  if (!Number.isFinite(s) || s < 0) return "";
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
};

export default class Sessions extends View {
  init(_props, cx) {
    this.isPanel = Boolean(props()?.panel);
    this.previous = null; // the snapshot before this run
    this.currentRaw = null;
    this.done = new Set(); // terminals already restored here
    this.known = null;
    this.note = null;
    this.auto = localStorage.getItem(AUTO_KEY) !== "0";
    this.autoTried = false;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
      if (saved && Array.isArray(saved.items)) this.previous = saved;
    } catch {}
    if (checking()) return;
    cx.spawn(async (cx) => {
      this.known = await knownAgents().catch(() => []);
      cx.notify();
    });
    this.track(cx);
    cx.timer.every(POLL, (cx) => {
      if (window()?.visible) this.track(cx);
    });
  }

  // Everything open now, saved so the next start can put it back.
  track(cx) {
    const byTerminal = new Map(panes().filter((p) => p.terminal).map((p) => [p.terminal, p]));
    const items = agents().map((a) => {
      const pane = byTerminal.get(a.address);
      return {
        terminal: a.address,
        space: a.space,
        spaceName: a.space_name,
        tab: a.tab,
        tabName: a.tab_name,
        key: a.program?.key ?? "agent",
        app: a.app ?? a.program?.name ?? "agent",
        title: a.title ?? "",
        folder: pane?.cwd ?? null,
      };
    });
    const raw = JSON.stringify(items);
    if (raw === this.currentRaw) return;
    this.currentRaw = raw;
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), items }));

    // Once per run: bring back what was open before, if the snapshot is old.
    if (!this.isPanel && !this.autoTried) {
      this.autoTried = true;
      const stale = this.previous && Date.now() - (this.previous.at ?? 0) > STALE_MS;
      if (this.auto && stale) for (const item of this.restorable()) this.restore(item, cx);
    }
    cx.notify();
  }

  // Saved sessions with no agent running at their terminal any more.
  restorable() {
    if (!this.previous) return [];
    const live = new Set(agents().map((a) => a.address));
    return this.previous.items.filter((it) => !live.has(it.terminal) && !this.done.has(it.terminal));
  }

  resumeCommand(item) {
    const base = this.known?.find((k) => k.key === item.key)?.run;
    const command = base && base.length ? base : [item.key];
    return [...command, ...(RESUME[item.key] ?? [])];
  }

  restore(item, cx) {
    this.done.add(item.terminal);
    const command = this.resumeCommand(item).join(" ");
    const pane = panes().find((p) => p.terminal === item.terminal);
    if (pane?.program?.shell) {
      // Same tab, same folder: type the resume command into the restored shell.
      cx.spawn(async (cx) => {
        const r = await hc(["send", item.terminal, command]).catch((e) => ({ code: 1, stderr: String(e), stdout: "" }));
        if (r.code !== 0) {
          this.done.delete(item.terminal);
          this.note = `Couldn't resume in ${item.terminal}: ${(r.stderr || r.stdout).trim().split("\n")[0]}`;
        }
        cx.notify();
      });
      cx.notify();
      return;
    }
    // The terminal is gone (or busy): reopen the session beside it, without
    // stealing the focus.
    const argv = this.resumeCommand(item);
    if (spaces().some((s) => s.id === item.space)) {
      run("tab.new", { space: item.space, folder: item.folder ?? undefined, argv, name: item.tabName ?? undefined, focus: false });
    } else {
      run("space.new", { name: item.spaceName ?? undefined, folder: item.folder ?? undefined, argv, focus: false });
    }
    cx.notify();
  }

  toggleAuto(cx) {
    this.auto = !this.auto;
    localStorage.setItem(AUTO_KEY, this.auto ? "1" : "0");
    cx.notify();
  }

  openMenu(cx) {
    openOverlay({
      mod: "sessions",
      kind: "popup",
      width: 320,
      height: 360,
      props: { panel: true, items: this.restorable() },
    });
  }

  // ---- the popup ------------------------------------------------------------

  panel(t, cx) {
    const base = props()?.items ?? [];
    const live = new Set(agents().map((a) => a.address));
    const items = base.filter((it) => !live.has(it.terminal) && !this.done.has(it.terminal));
    const overlay = props()?.overlay;
    return v_flex().id("sessions-panel").size_full().min_h(0).bg(t.popover).text_color(t.foreground)
      .child(h_flex().h(32).px(8).gap(6).items_center()
        .child(svg("mods/sessions/icon.svg").size(13).text_color(t.dim))
        .child(div().flex_1().text_size(12.5).font_medium().child("Sessions"))
        .child(chip(t, "sessions-auto", this.auto ? "restore on start: on" : "restore on start: off", (_e, cx) => this.toggleAuto(cx), this.auto))
        .when(items.length > 0, (el) => el.child(chip(t, "sessions-all", "restore all", (_e, cx) => {
          for (const item of items) this.restore(item, cx);
          cx.notify();
        }, true))))
      .when(Boolean(this.note), (el) => el.child(div().px(8).pb(2).text_size(10.5).text_color(t.blocked).child(this.note)))
      .child(v_flex().id("sessions-list").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").px(8).pb(8).gap(1)
        .when(items.length === 0, (el) => el.child(v_flex().py(4).gap(4)
          .child(empty(t, "Nothing to restore: every saved session is running."))
          .child(div().text_size(10.5).text_color(t.dim)
            .child("Sessions are saved while agents run, and resumed on start with --continue."))))
        .children(items.map((item) =>
          h_flex().id(`sessions-item-${item.terminal}`).h(32).flex_none().px(6).gap(7).items_center().rounded(7).hover((s) => s.bg(t.hover))
            .tooltip(`${item.folder ?? ""}\n${item.terminal} · ${item.key}`)
            .child(dot(t, item.key === "opencode" ? t.ansi6 : item.key === "claude" ? t.ansi3 : t.muted))
            .child(v_flex().flex_1().min_w(0).gap(0)
              .child(div().truncate().text_size(12).child(item.folder?.split("/").pop() || item.spaceName || item.key))
              .child(div().truncate().text_size(10).text_color(t.dim).child(item.title || item.folder || "")))
            .child(tag(t, item.key))
            .child(chip(t, `sessions-restore-${item.terminal}`, "restore", (_e, cx) => this.restore(item, cx), false)))
        ))
      .child(h_flex().h(24).px(8).gap(6).items_center().text_size(10).text_color(t.dim)
        .child(div().flex_1().truncate()
          .child(this.previous ? `saved ${ago(this.previous.at)} ago · ${this.previous.items.length} sessions` : "no saved sessions yet"))
        .child(chip(t, "sessions-done", "done", () => overlay && closeOverlay(overlay), false)));
  }

  // ---- the app bar button ---------------------------------------------------

  render(cx) {
    const t = theme();
    if (this.isPanel) return this.panel(t, cx);
    // App bar settings can put the button away; the mod keeps its work.
    if (layoutOptions()?.appbar_sessions === "hide") return div().size_full();
    const count = this.restorable().length;
    return h_flex().id("sessions-toggle").size_full().px(3).items_center().justify_center()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => this.openMenu(cx))
      .child(h_flex().id("sessions-btn").h(28).px(5).gap(4).flex_none().items_center().rounded(6)
        .text_color(count ? t.accent : t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(count ? `${count} session${count === 1 ? "" : "s"} to restore` : "Agent sessions")
        .child(svg("mods/sessions/icon.svg").size(14))
        .when(count > 0, (el) => el.child(div().text_size(10).font_medium().child(String(count)))));
  }
}
