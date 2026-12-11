// App bar & look options: real radio groups for what the tab bar shows, plus
// pane gaps, theme and panel width. It reads and writes the same layout
// options as Settings > Look (settings.json -> layouts.omarchy.*), so both
// stay in sync. Opened by right-clicking the fold chevron in the app bar, or
// from the command palette.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, readTextFile, writeTextFile, theme, props, closeOverlay, checking, run, layout, themes } from "herdr";

const PATH = `${appHome()}/settings.json`;

const PANELS = [
  ["appbar_files", "Files"],
  ["appbar_changes", "Changes"],
  ["appbar_git", "Git"],
  ["appbar_github", "GitHub"],
  ["appbar_vitals", "Vitals"],
  ["appbar_docker", "Docker"],
  ["appbar_cloudflare", "Cloudflare"],
  ["appbar_ports", "Ports"],
  ["appbar_repo_health", "Repos"],
  ["appbar_cf_deploys", "Deploys"],
  ["appbar_docker_pro", "Docker Pro"],
  ["appbar_audio", "Audio"],
  ["appbar_tailscale", "Tailscale"],
  ["appbar_disk", "Disk"],
  ["appbar_top", "Processes"],
  ["appbar_services", "Services"],
  ["appbar_updates", "Updates"],
  ["appbar_clipboard", "Clipboard"],
  ["appbar_notes", "Notes"],
  ["appbar_ai_usage", "AI usage"],
];

const THEME_CHOICES = [
  ["omarchy-dark", "Omarchy Dark"],
  ["omarchy", "Omarchy Light"],
  ["atom-one-dark", "Atom"],
  ["win98", "Win98"],
];

const WIDTH_CHOICES = [
  [320, "Narrow"],
  [368, "Default"],
  [480, "Wide"],
];

export default class AppbarSettings extends View {
  init(_props, cx) {
    this.cfg = null;
    this.error = null;
    this.saved = null;
    if (checking()) return;
    this.load(cx);
  }

  async read() {
    const text = await readTextFile(PATH);
    return { text, cfg: JSON.parse(text) };
  }

  load(cx) {
    cx.spawn(async (cx) => {
      try {
        const { cfg } = await this.read();
        this.cfg = cfg;
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  value(key) {
    const v = this.cfg?.layouts?.omarchy?.[key];
    return v === false || v === "hide" ? "hide" : "show";
  }

  stored(key, fallback) {
    const v = this.cfg?.layouts?.omarchy?.[key];
    return v === undefined ? fallback : String(v);
  }

  activeTheme() {
    if (this.themeName) return this.themeName;
    const t = theme();
    return themes().find((x) => x.colors?.background === t.background && x.colors?.accent === t.accent)?.name ?? null;
  }

  panelWidth() {
    if (this.panelPx) return this.panelPx;
    const find = (node) => {
      if (!node || typeof node !== "object") return null;
      if (node.id === "panel") return node;
      for (const c of node.children ?? []) { const hit = find(c); if (hit) return hit; }
      return null;
    };
    return find(layout())?.size?.px ?? 368;
  }

  // Top-level settings (zoom, sounds): same read-modify-write discipline.
  setTop(key, value, cx) {
    cx.spawn(async (cx) => {
      try {
        const { text, cfg } = await this.read();
        cfg[key] = value;
        await writeTextFile(PATH, `${JSON.stringify(cfg, null, 2)}\n`, text);
        this.cfg = cfg;
        this.error = null;
        this.saved = key;
        cx.timer.after(1200, (cx) => {
          if (this.saved !== key) return;
          this.saved = null;
          cx.notify();
        });
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  // Read, change one key, write back only if the file did not change meanwhile.
  set(key, value, cx) {
    cx.spawn(async (cx) => {
      try {
        const { text, cfg } = await this.read();
        if (!cfg.layouts) cfg.layouts = {};
        if (!cfg.layouts.omarchy) cfg.layouts.omarchy = {};
        cfg.layouts.omarchy[key] = value;
        await writeTextFile(PATH, `${JSON.stringify(cfg, null, 2)}\n`, text);
        this.cfg = cfg;
        this.error = null;
        this.saved = key;
        cx.timer.after(1200, (cx) => {
          if (this.saved !== key) return;
          this.saved = null;
          cx.notify();
        });
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  radio(t, id, label, on, action) {
    return h_flex().id(id).h(18).gap(4).items_center().cursor_pointer().on_click(action)
      .child(div().size(11).flex_none().rounded(6).flex().items_center().justify_center()
        .bg(on ? t.accent : t.hover)
        .when(on, (el) => el.child(div().size(5).rounded(3).bg(t.background))))
      .child(div().text_size(10.5).text_color(on ? t.foreground : t.dim).child(label));
  }

  row(t, key, label, cx) {
    const value = this.value(key);
    return h_flex().h(22).gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(11.5)
        .text_color(this.saved === key ? t.accent : t.muted).child(label))
      .child(this.radio(t, `${key}-show`, "Show", value === "show", () => this.set(key, "show", cx)))
      .child(this.radio(t, `${key}-hide`, "Hide", value === "hide", () => this.set(key, "hide", cx)));
  }

  chip(t, id, label, on, action) {
    return h_flex().id(id).h(20).px(6).flex_none().items_center().rounded(4).text_size(10.5).cursor_pointer()
      .when(on, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(!on, (el) => el.bg(t.hover).text_color(t.muted).hover((s) => s.bg(t.selected).text_color(t.foreground)))
      .on_click(action).child(label);
  }

  choiceRow(t, key, label, options, cx) {
    const value = this.stored(key, options[0][0]);
    return h_flex().h(22).gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(11.5)
        .text_color(this.saved === key ? t.accent : t.muted).child(label))
      .children(options.map(([v, l]) => this.chip(t, `${key}-${v}`, l, value === v, () => this.set(key, v, cx))));
  }

  themeRow(t, cx) {
    const active = this.activeTheme();
    return h_flex().h(22).gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child("Theme"))
      .children(THEME_CHOICES.map(([name, label]) => this.chip(t, `theme-${name}`, label, active === name, (_e, c) => {
        this.themeName = name;
        run("app.theme", { name });
        c.notify();
      })));
  }

  widthRow(t, cx) {
    const current = this.panelWidth();
    const nearest = WIDTH_CHOICES.reduce((best, [px]) => Math.abs(px - current) < Math.abs(best - current) ? px : best, WIDTH_CHOICES[0][0]);
    return h_flex().h(22).gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child("Panel width"))
      .children(WIDTH_CHOICES.map(([px, label]) => this.chip(t, `panel-width-${px}`, label, nearest === px, (_e, c) => {
        this.panelPx = px;
        run("layout.resize", { id: "panel", px });
        c.notify();
      })));
  }

  zoomRow(t, cx) {
    const zooms = [0.9, 1, 1.1, 1.25];
    const current = Number(this.cfg?.zoom ?? 1) || 1;
    const nearest = zooms.reduce((best, z) => Math.abs(z - current) < Math.abs(best - current) ? z : best, zooms[0]);
    return h_flex().h(22).gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(11.5)
        .text_color(this.saved === "zoom" ? t.accent : t.muted).child("Zoom"))
      .children(zooms.map((z) => this.chip(t, `zoom-${z}`, `${z}×`, nearest === z, () => this.setTop("zoom", z, cx))));
  }

  soundsRow(t, cx) {
    const on = this.cfg?.sounds?.enabled !== false;
    return h_flex().h(22).gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(11.5)
        .text_color(this.saved === "sounds" ? t.accent : t.muted).child("Sounds"))
      .child(this.chip(t, "sounds-on", "On", on, () => this.setTop("sounds", { enabled: true }, cx)))
      .child(this.chip(t, "sounds-off", "Off", !on, () => this.setTop("sounds", { enabled: false }, cx)));
  }

  heading(t, title) {
    return h_flex().h(22).items_center().gap(6)
      .child(div().text_size(10.5).font_medium().text_color(t.dim).child(title))
      .child(div().flex_1().h(1).bg(t.border));
  }

  render(cx) {
    const t = theme();
    const overlay = props()?.overlay;
    const body = this.cfg
      ? v_flex().gap(1)
        .child(this.row(t, "appbar_panel_buttons", "All panel buttons", cx))
        .child(this.heading(t, "Panel buttons"))
        .children(PANELS.map(([key, label]) => this.row(t, key, label, cx)))
        .child(this.heading(t, "Window"))
        .child(this.row(t, "appbar_window_buttons", "Window buttons", cx))
        .child(this.heading(t, "Sessions"))
        .child(this.row(t, "appbar_sessions", "Sessions button", cx))
        .child(this.heading(t, "Look"))
        .child(this.choiceRow(t, "pane_gaps", "Pane gaps", [["off", "Off"], ["4", "4"], ["8", "8"], ["12", "12"]], cx))
        .child(this.themeRow(t, cx))
        .child(this.widthRow(t, cx))
        .child(this.zoomRow(t, cx))
        .child(this.soundsRow(t, cx))
      : v_flex().px(2).py(6).text_size(11.5).text_color(t.dim).child("Reading settings…");
    return v_flex().id("appbar-settings").size_full().min_h(0).bg(t.popover).text_color(t.foreground)
      .child(h_flex().h(30).px(2).gap(6).items_center()
        .child(div().flex_1().text_size(12.5).font_medium().child("Configure"))
        .child(h_flex().id("appbar-settings-done").h(20).px(6).flex_none().items_center().rounded(4).bg(t.hover)
          .text_size(10.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.selected).text_color(t.foreground))
          .on_click(() => overlay && closeOverlay(overlay)).child("done")))
      .when(Boolean(this.error), (el) => el.child(div().px(2).pb(4).text_size(10.5).text_color(t.blocked).child(this.error)))
      .child(v_flex().id("appbar-settings-body").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").p(2).gap(1)
        .child(body));
  }
}
