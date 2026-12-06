// Audio: the PipeWire output, its volume, every sink, the apps playing, and
// cliamp (the terminal music player) when it runs.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Slider, SliderTrack, SliderIndicator, SliderThumb, SliderState } from "gpui-base";
import { exec, theme, checking, window, run, closeOverlay, props, settings } from "herdr";
import { head, iconButton, chip, section, loading, errorBox, body, foot, NARROW, panelShown, size } from "./ui.js";

const POLL = 5000;

const SCRIPT = `printf '@@master\\n'; wpctl get-volume @DEFAULT_AUDIO_SINK@ 2>&1
printf '@@sink\\n'; wpctl inspect @DEFAULT_AUDIO_SINK@ 2>/dev/null | grep -E '^\\s*\\*? ?node.description|^\\s*\\*? ?node.name' | head -2
printf '@@sinks\\n'; wpctl status 2>/dev/null | sed -n '/Sinks:/,/Sources:/p'
printf '@@streams\\n'; pactl list sink-inputs 2>/dev/null
printf '@@cliamp\\n'; cliamp status 2>&1
printf '@@history\\n'; cliamp history 2>&1 | head -9`;

function sections(out) {
  const map = {};
  let key = null;
  for (const line of out.split("\n")) {
    const m = /^@@(\w+)$/.exec(line);
    if (m) { key = m[1]; map[key] = []; continue; }
    if (key) map[key].push(line);
  }
  return map;
}

// "Volume: 0.35 [MUTED]"
function parseMaster(lines) {
  const text = (lines ?? []).join(" ");
  const volume = Number(/Volume:\s*([\d.]+)/.exec(text)?.[1] ?? 0);
  return { volume: Math.round(volume * 100), muted: /\[MUTED\]/.test(text) };
}

// wpctl status "Sinks:" lines: "│  *   62. name [vol: 0.00]"
function parseSinks(lines) {
  const sinks = [];
  for (const line of lines ?? []) {
    const m = /^\s*[│├└─]*\s*(\*)?\s*(\d+)\.\s+(.*?)\s+\[vol:\s*([\d.]+)\]\s*$/.exec(line);
    if (!m) continue;
    sinks.push({ id: Number(m[2]), name: m[3].trim(), volume: Math.round(Number(m[4]) * 100), default: Boolean(m[1]) });
  }
  return sinks;
}

// pactl list sink-inputs, one block per playing app.
function parseStreams(lines) {
  const streams = [];
  let cur = null;
  for (const line of lines ?? []) {
    const start = /^Sink Input #(\d+)/.exec(line);
    if (start) {
      cur = { index: Number(start[1]), app: "", media: "", volume: 100, muted: false, corked: false };
      streams.push(cur);
      continue;
    }
    if (!cur) continue;
    const field = /^\s*([\w.-]+) = (.*)$/.exec(line);
    if (field) {
      const [, key, value] = field;
      if (key === "application.name") cur.app = value.replace(/^"|"$/g, "");
      else if (key === "media.name") cur.media = value.replace(/^"|"$/g, "");
      continue;
    }
    const vol = /^\s*Volume:.*?(\d+)%/.exec(line);
    if (vol) cur.volume = Number(vol[1]);
    if (/^\s*Mute: yes/.test(line)) cur.muted = true;
    if (/^\s*Corked: yes/.test(line)) cur.corked = true;
  }
  return streams.map((s) => ({ ...s, app: s.app || s.media || "stream" }));
}

// "500 Series … (HD Audio) HDMI / DisplayPort 3 Output (Stereo)" reads as
// "HDMI / DisplayPort 3 Output (Stereo)": drop the model prefix up to ")".
const sinkLabel = (name) => {
  if (!name) return "";
  const cut = name.indexOf(") ");
  return cut >= 0 ? name.slice(cut + 2) : name;
};

export default class Audio extends View {
  init(_props, cx) {
    this.data = null;
    this.error = null;
    this.loading = false;
    this.preview = null; // volume while the slider is dragged
    this.note = null;
    this.width = 368;
    this.vol = SliderState.new({ min: 0, max: 100, step: 1, value: 0 });
    this.vol.on("change", (value, cx) => {
      this.preview = typeof value === "number" ? Math.round(value) : value[0];
      cx.notify();
    });
    this.vol.on("release", (value, cx) => {
      const v = typeof value === "number" ? Math.round(value) : value[0];
      this.preview = null;
      this.sh(`wpctl set-volume @DEFAULT_AUDIO_SINK@ ${v}%`, cx);
    });
    if (checking()) return;
    this.load(cx);
    cx.timer.every(POLL, (cx) => {
      if (window()?.visible && (props()?.overlay || panelShown("audio"))) this.load(cx);
    });
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", SCRIPT], { timeout: 30000 });
        if (r.stdout === this.lastRaw && this.data) return; // nothing changed: no redraw
        this.lastRaw = r.stdout;
        const sec = sections(r.stdout);
        const master = parseMaster(sec.master);
        const sinkLines = sec.sink ?? [];
        const description = sinkLines.map((l) => /node\.description = "(.*)"/.exec(l)?.[1]).find(Boolean)
          ?? sinkLines.map((l) => /node\.name = "(.*)"/.exec(l)?.[1]).find(Boolean) ?? "";
        const sinks = parseSinks(sec.sinks);
        if (!sinks.length && description) sinks.push({ id: null, name: description, volume: master.volume, default: true });
        this.data = {
          master,
          description,
          sinks,
          streams: parseStreams(sec.streams),
          cliamp: (sec.cliamp ?? []).join("\n").trim(),
          cliampRunning: !/not running/i.test((sec.cliamp ?? []).join(" ")),
          history: (sec.history ?? []).filter((l) => /^\s*\d+\./.test(l)).map((l) => l.replace(/^\s*\d+\.\s*/, "").trim()),
        };
        if (this.preview === null) this.vol.set_value(master.volume);
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  // Run one shell command, then read everything again.
  sh(command, cx) {
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", command]).catch((e) => ({ code: 1, stderr: String(e), stdout: "" }));
      if (r.code !== 0) this.note = (r.stderr || r.stdout).trim().split("\n")[0];
      cx.timer.after(250, (cx) => {
        this.load(cx);
        cx.notify();
      });
      cx.notify();
    });
  }

  hide() {
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    else run("layout.hide", { id: "panel" });
  }

  master(t, cx) {
    const m = this.data.master;
    const volume = this.preview ?? m.volume;
    return v_flex().gap(4).px(8).pb(2)
      .child(h_flex().h(22).gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(size.row).font_medium().tooltip(this.data.description)
          .child(sinkLabel(this.data.description) || "Default output"))
        .child(div().flex_none().text_size(size.meta).text_color(m.muted ? t.blocked : t.dim).child(m.muted ? "muted" : `${volume}%`)))
      .child(Slider.new(this.vol).child(
        SliderTrack.new(this.vol).flex().items_center().h(22).w_full().child(
          SliderIndicator.new(this.vol).relative().w_full().h(5).rounded(3).bg(t.border)
            .range_style((fill) => fill.rounded(3).bg(m.muted ? t.dim : t.accent))
            .child(SliderThumb.new(this.vol).size(12).rounded(6).bg(m.muted ? t.dim : t.accent).ml(-6)),
        ),
      ))
      .child(h_flex().gap(4).items_center()
        .child(chip(t, "audio-mute", m.muted ? "Unmute" : "Mute", (_e, cx) => this.sh("wpctl set-mute @DEFAULT_AUDIO_SINK@ toggle", cx), m.muted, m.muted))
        .child(chip(t, "audio-down", "−5", (_e, cx) => this.sh("wpctl set-volume @DEFAULT_AUDIO_SINK@ 5%-", cx)))
        .child(chip(t, "audio-up", "+5", (_e, cx) => this.sh("wpctl set-volume @DEFAULT_AUDIO_SINK@ 5%+", cx)))
        .child(div().flex_1())
        .when(Boolean(this.note), (el) => el.child(div().min_w(0).truncate().text_size(size.meta).text_color(t.blocked).tooltip(this.note).child(this.note))));
  }

  outputs(t, cx) {
    const narrow = this.narrow;
    return v_flex().gap(1)
      .child(section(t, "Outputs", String(this.data.sinks.length)))
      .children(this.data.sinks.map((s) =>
        h_flex().id(`audio-sink-${s.id ?? s.name}`).h(28).flex_none().px(8).gap(7).items_center().rounded(7)
          .when(!s.default, (el) => el.cursor_pointer().hover((h) => h.bg(t.hover)))
          .tooltip(s.default ? s.name : `${s.name}\nClick to use it`)
          .when(s.id !== null && !s.default, (el) => el.on_click((_e, cx) => this.sh(`wpctl set-default ${s.id}`, cx)))
          .child(div().w(8).flex_none().text_size(size.meta).text_color(t.accent).child(s.default ? "●" : ""))
          .child(div().flex_1().min_w(0).truncate().text_size(size.row).text_color(s.default ? t.foreground : t.muted).child(sinkLabel(s.name)))
          .child(div().flex_none().text_size(size.meta).text_color(t.dim).child(`${s.volume}%`))));
  }

  apps(t, cx) {
    const streams = this.data.streams;
    const narrow = this.narrow;
    return v_flex().gap(1)
      .child(section(t, "Apps", streams.length ? String(streams.length) : ""))
      .when(streams.length === 0, (el) => el.child(div().px(8).py(2).text_size(size.second).text_color(t.dim).child("Nothing is playing.")))
      .children(streams.map((s) =>
        h_flex().id(`audio-app-${s.index}`).h(28).flex_none().px(8).gap(6).items_center().rounded(7).hover((h) => h.bg(t.hover))
          .tooltip(s.media || s.app)
          .child(div().size(6).flex_none().rounded(3).bg(s.corked ? t.dim : s.muted ? t.blocked : t.ansi2))
          .child(div().flex_1().min_w(0).truncate().text_size(size.row).text_color(s.muted ? t.dim : t.foreground).child(s.app))
          .when(!narrow, (el) => el.child(chip(t, `audio-app-down-${s.index}`, "−", (_e, cx) => this.sh(`pactl set-sink-input-volume ${s.index} 5%-`, cx))))
          .child(div().w(30).flex_none().text_size(size.meta).text_color(t.dim).child(`${s.volume}%`))
          .when(!narrow, (el) => el.child(chip(t, `audio-app-up-${s.index}`, "+", (_e, cx) => this.sh(`pactl set-sink-input-volume ${s.index} 5%+`, cx))))
          .child(chip(t, `audio-app-mute-${s.index}`, s.muted ? "unmute" : "mute", (_e, cx) => this.sh(`pactl set-sink-input-mute ${s.index} toggle`, cx), s.muted, true))));
  }

  cliamp(t, cx) {
    const running = this.data.cliampRunning;
    const statusLines = (this.data.cliamp ?? "").split("\n").filter(Boolean).slice(0, 3);
    return v_flex().gap(1)
      .child(section(t, "cliamp", running ? "playing" : "not running"))
      .when(!running, (el) => el
        .child(h_flex().h(24).px(8).gap(6).items_center()
          .child(chip(t, "cliamp-open", "Open cliamp", () => run("terminal.open", { argv: ["cliamp"], name: "cliamp" }), true)))
        .when(this.data.history.length > 0, (sub) => sub.child(
          v_flex().pt(2).children(this.data.history.map((track, i) =>
            div().id(`cliamp-h-${i}`).h(22).px(8).flex().items_center().text_size(size.meta).text_color(t.dim).truncate()
              .tooltip(track).child(track))))))
      .when(running, (el) => el
        .child(v_flex().px(8).py(2).gap(1).children(statusLines.map((line, i) =>
          div().id(`cliamp-s-${i}`).text_size(size.second).text_color(i === 0 ? t.foreground : t.muted).truncate().tooltip(line).child(line))))
        .child(h_flex().h(24).px(8).gap(4).items_center()
          .child(chip(t, "cliamp-prev", "prev", () => this.sh("cliamp prev", cx)))
          .child(chip(t, "cliamp-toggle", "play/pause", () => this.sh("cliamp toggle", cx), true))
          .child(chip(t, "cliamp-next", "next", () => this.sh("cliamp next", cx)))));
  }

  render(cx) {
    const t = theme();
    this.narrow = this.width / (settings().zoom || 1) < NARROW;
    const list = body("audio-body");
    if (this.error && !this.data) {
      list.child(errorBox(t, "Couldn't read the audio", this.error,
        [iconButton(t, "audio-retry", svg("mods/workspace-chrome/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]));
    } else if (!this.data) {
      list.child(loading(t, "Reading audio…"));
    } else {
      list.child(this.master(t, cx)).child(this.outputs(t, cx)).child(this.apps(t, cx)).child(this.cliamp(t, cx));
    }
    return v_flex().id("audio").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .child(head(t, {
        icon: "mods/audio/icon.svg",
        title: "Audio",
        aside: this.data ? `${this.preview ?? this.data.master.volume}%` : "",
        buttons: [
          iconButton(t, "audio-refresh", svg("mods/workspace-chrome/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.loading),
        ],
      }))
      .child(list)
      .child(foot(t,
        this.data ? `${this.data.sinks.length} outputs · ${this.data.streams.length} apps` : "",
        this.data ? (this.data.cliampRunning ? "cliamp playing" : "cliamp off") : ""));
  }
}
