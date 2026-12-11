// All commands: every Herdr command with its arguments, its description
// (row tooltip) and the keybinding that runs it. Searchable; Enter or
// click copies the `herdr-app do …` invocation. Opened with
// ctrl-shift-h, or from the palette ("Help: all commands & shortcuts").

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { commands, keys, theme, checking, props, closeOverlay, window as win } from "herdr";
import { head, iconButton, searchField, body, foot, empty, size } from "./ui.js";

const GROUPS = ["app", "tab", "pane", "space", "layout", "terminal", "agent", "window", "mod", "overlay"];

// Pretty key labels (same formatter as the palette).
function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

// Every binding that runs `name` (plain, `name:arg`, or JSON action), any section.
function boundKeys(name, bound) {
  const out = [];
  for (const b of bound) {
    let hit = b.action === name || b.action.startsWith(`${name}:`);
    if (!hit && b.action.startsWith("{")) {
      try { hit = JSON.parse(b.action).command === name; } catch {}
    }
    if (hit) out.push(b);
  }
  return out;
}

export default class CmdHelp extends View {
  init(_props, cx) {
    this.query = "";
    this.at = 0;
    this.copied = null;
    this.handle = cx.focus_handle();
    this.search = InputState.new({ placeholder: "Search commands, arguments or shortcuts…" });
    this.search.on("change", (_e, cx) => {
      this.query = this.search.value();
      this.at = 0;
      cx.notify();
    });
    if (checking()) return;
    this.search.focus();
    cx.timer.after(600, () => this.search.focus());
  }

  close() {
    closeOverlay(props().overlay);
  }

  rows() {
    const bound = keys();
    const q = this.query.trim().toLowerCase();
    const all = commands().map((c) => ({ ...c, bound: boundKeys(c.name, bound) }));
    const shown = q
      ? all.filter((c) => `${c.name} ${(c.args ?? []).map((a) => a.name).join(" ")} ${c.about} ${c.bound.map((b) => b.keys).join(" ")}`.toLowerCase().includes(q))
      : all;
    const order = (name) => {
      const i = GROUPS.indexOf(name.split(".")[0]);
      return i < 0 ? 99 : i;
    };
    return shown.sort((a, b) => order(a.name) - order(b.name) || a.name.localeCompare(b.name));
  }

  copyCmd(c, cx) {
    if (!c) return;
    cx.write_to_clipboard(`herdr-app do ${c.name}`);
    this.copied = `Copied: herdr-app do ${c.name}`;
    cx.timer.after(1400, (cx) => {
      if (!this.copied?.startsWith("Copied")) return;
      this.copied = null;
      cx.notify();
    });
    cx.notify();
  }

  row(t, c, i, on, mac, cx) {
    const args = (c.args ?? []).map((a) => a.required ? `${a.name}*` : a.name).join(", ");
    const keysText = c.bound.length
      ? c.bound.map((b) => formatShortcut(b.keys, mac) + (b.section !== "global" ? " (terminal)" : "")).join("  ·  ")
      : "";
    return h_flex().id(`cmd-${i}`).h(28).flex_none().px(8).gap(10).items_center().rounded(7)
      .when(on, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover)).cursor_pointer()
      .tooltip(`${c.about}\n\nClick to copy: herdr-app do ${c.name}`)
      .on_hover((h, cx2) => { if (h && this.at !== i) { this.at = i; cx2.notify(); } })
      .on_click((_e, cx2) => this.copyCmd(c, cx2))
      .child(div().flex_none().w(150).truncate().font_family("JetBrains Mono").text_size(size.second)
        .font_medium().text_color(on ? t.foreground : t.muted).tooltip(c.name).child(c.name))
      .child(div().flex_1().min_w(0).truncate().text_size(size.micro).text_color(t.dim)
        .tooltip(args || "no arguments").child(args ? `{${args}}` : ""))
      .child(div().flex_none().text_size(size.meta).text_color(keysText ? t.accent : t.dim)
        .child(keysText || "—"));
  }

  render(cx) {
    const t = theme();
    const mac = win()?.platform === "macos";
    const rows = this.rows();
    this.at = Math.min(this.at, Math.max(0, rows.length - 1));
    const boundCount = rows.filter((c) => c.bound.length).length;
    const list = body("cmdhelp-body").gap(1);
    if (!rows.length) {
      list.child(empty(t, `Nothing matches "${this.query}".`));
    } else {
      list.children(rows.map((c, i) => this.row(t, c, i, i === this.at, mac, cx)));
    }
    return v_flex().id("cmdhelp").size_full().min_h(0).track_focus(this.handle)
      .bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx2) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (k === "down") this.at = Math.min(this.at + 1, rows.length - 1);
        else if (k === "up") this.at = Math.max(this.at - 1, 0);
        else if (k === "pagedown") this.at = Math.min(this.at + 12, rows.length - 1);
        else if (k === "pageup") this.at = Math.max(this.at - 12, 0);
        else if (k === "home") this.at = 0;
        else if (k === "end") this.at = rows.length - 1;
        else if (k === "enter") { this.copyCmd(rows[this.at], cx2); return; }
        else return;
        cx2.stop_propagation();
        cx2.notify();
      })
      .child(head(t, {
        icon: "mods/cmdhelp/icon.svg",
        title: "All commands",
        aside: `${rows.length}`,
        buttons: [
          iconButton(t, "cmdhelp-close", svg("mods/workspace-chrome/x.svg").size(13), "Close (Esc)", () => this.close()),
        ],
      }))
      .child(searchField(t, this.search))
      .child(list)
      .child(foot(t, `${rows.length} commands · ${boundCount} with a shortcut · * required arg · Enter copies the command`, this.copied));
  }
}
