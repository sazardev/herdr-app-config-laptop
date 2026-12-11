// AI usage: plan limits for the coding agents on this machine. Claude
// Code publishes its rolling windows to ~/.cache/herdr-claude-limits.json
// (via the statusLine cache in my-herdr-setup); other providers have no
// local cache yet and say so. Re-reads the cache every 30 s while shown.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, checking, window, props, readTextFile, home } from "herdr";
import { head, iconButton, section, metric, bar, tone, empty, loading, errorBox, body, foot, panelShown, size } from "./ui.js";

const POLL = 30000;
const PATH = `${home()}/.cache/herdr-claude-limits.json`;
const OTHERS = [
  ["Codex", "no local cache yet"],
  ["OpenCode (Go)", "no local cache yet"],
  ["Grok", "no local cache yet"],
];

function span(sec) {
  const m = Math.floor(Math.max(0, sec) / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d) return `${d}d ${h % 24}h`;
  if (h) return `${h}h ${m % 60}m`;
  return `${m}m`;
}
const relTime = (epochSec) => epochSec - Date.now() / 1000 <= 0 ? "due" : `in ${span(epochSec - Date.now() / 1000)}`; // until reset
const ago = (epochSec) => span(Date.now() / 1000 - epochSec); // since update

function windowRow(t, title, w) {
  if (!w || w.used_percentage === undefined) return div();
  const pct = Number(w.used_percentage) || 0;
  return v_flex().flex_none().gap(2)
    .child(h_flex().h(16).items_center().child(bar(t, pct, tone(t, pct))))
    .child(metric(t, title, w.resets_at ? `${Math.round(pct)}% · resets ${relTime(w.resets_at)}` : `${Math.round(pct)}%`));
}

export default class AiUsage extends View {
  init(_props, cx) {
    this.data = undefined; // undefined: not read yet; null: no cache file
    this.error = null;
    this.busy = false;
    if (checking()) return;
    this.load(cx);
    cx.timer.every(POLL, (cx) => {
      if (window()?.visible && (props()?.overlay || panelShown("ai-usage"))) this.load(cx);
    });
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(PATH);
        if (text === null) {
          this.data = null;
        } else {
          if (text === this.lastRaw && this.data) return;
          this.lastRaw = text;
          this.data = JSON.parse(text);
        }
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e).split("\n")[0];
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  render(cx) {
    const t = theme();
    const list = body("ai-usage-body");
    if (this.error && this.data === undefined) {
      list.child(errorBox(t, "Couldn't read the usage cache", this.error,
        [iconButton(t, "ai-usage-retry", svg("mods/github/icons/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]));
    } else if (this.data === undefined) {
      list.child(loading(t, "Reading usage…"));
    } else if (this.data === null) {
      list.child(v_flex().px(8).gap(12).children([
        empty(t, "No Claude limits cached yet. They appear here after a Claude Code response writes the statusline cache (~/.cache/herdr-claude-limits.json)."),
      ]));
    } else {
      list.child(v_flex().px(8).gap(12).children([
        v_flex().gap(2).children([
          section(t, "Claude", `${Math.round(this.data.five_hour?.used_percentage ?? 0)}% of 5h`),
          windowRow(t, "5-hour window", this.data.five_hour),
          windowRow(t, "7-day window", this.data.seven_day),
        ]),
      ]));
    }
    const others = v_flex().px(8).gap(2).children(
      OTHERS.map(([name, note]) => h_flex().h(20).items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(size.second).text_color(t.muted).child(name))
        .child(div().flex_none().text_size(size.micro).text_color(t.dim).child(note))));
    return v_flex().id("ai-usage").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .child(head(t, {
        icon: "mods/ai-usage/icon.svg",
        title: "AI usage",
        aside: this.data?.five_hour?.used_percentage !== undefined ? `${Math.round(this.data.five_hour.used_percentage)}% used` : "",
        buttons: [
          iconButton(t, "ai-usage-refresh", svg("mods/github/icons/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.busy),
        ],
      }))
      .child(list)
      .child(others)
      .child(foot(t, this.data?.updated ? `cache updated ${ago(this.data.updated)} ago` : "", ""));
  }
}
