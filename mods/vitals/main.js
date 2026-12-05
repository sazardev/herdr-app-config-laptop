// Vitals: CPU, memory, disk, battery, network and machine status in the side
// panel. One cheap shell read per sample; it pauses while the page is hidden.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, theme, checking, run, machines } from "herdr";

const PANEL = "panel";
const SAMPLE_MS = 2000;
const HISTORY = 30;
const SCRIPT = `printf '@host\\n'; hostname
printf '@cpu\\n'; head -n 1 /proc/stat
printf '@mem\\n'; grep -E '^(MemTotal|MemAvailable|SwapTotal|SwapFree):' /proc/meminfo
printf '@load\\n'; cat /proc/loadavg
printf '@up\\n'; cut -d' ' -f1 /proc/uptime
printf '@net\\n'; cat /proc/net/dev
printf '@disk\\n'; df -P -k / 2>/dev/null | tail -n +2
printf '@batt\\n'
for b in /sys/class/power_supply/BAT*; do
  [ -d "$b" ] || continue
  printf 'capacity '; cat "$b/capacity" 2>/dev/null
  printf 'status '; cat "$b/status" 2>/dev/null
done
printf '@ac\\n'
for a in /sys/class/power_supply/A{C,DP}*; do
  [ -d "$a" ] || continue
  cat "$a/online" 2>/dev/null
done
printf '@temp\\n'
for t in /sys/class/thermal/thermal_zone*/temp; do
  [ -r "$t" ] && cat "$t" 2>/dev/null
done
exit 0`;

const GIB = 2 ** 30;

function part(out, name) {
  return out.split(`@${name}\n`)[1]?.split("\n@")[0] ?? "";
}

function parse(out) {
  const host = part(out, "host").trim();

  const cpu = part(out, "cpu").trim().split(/\s+/).slice(1).map(Number);
  const total = cpu.slice(0, 8).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  const idle = (cpu[3] || 0) + (cpu[4] || 0);

  const mem = {};
  for (const m of part(out, "mem").matchAll(/^(\w+):\s+(\d+)/gm)) mem[m[1]] = Number(m[2]) * 1024;
  const memTotal = mem.MemTotal || 0, memAvail = mem.MemAvailable || 0;
  const swapTotal = mem.SwapTotal || 0, swapFree = mem.SwapFree || 0;

  const load = part(out, "load").trim().split(/\s+/).slice(0, 3).map(Number);
  const uptime = Number(part(out, "up").trim().split(/\s+/)[0]) || 0;

  let rx = 0, tx = 0;
  for (const line of part(out, "net").split("\n")) {
    const m = /^\s*([^:]+):\s*(.*)$/.exec(line);
    if (!m || m[1].trim() === "lo") continue;
    const f = m[2].trim().split(/\s+/).map(Number);
    rx += f[0] || 0;
    tx += f[8] || 0;
  }

  const df = part(out, "disk").trim().split("\n").at(-1)?.trim().split(/\s+/) ?? [];
  const disk = df.length >= 6
    ? { total: Number(df[1]) * 1024, used: Number(df[2]) * 1024, free: Number(df[3]) * 1024 }
    : null;

  const batt = part(out, "batt").trim().split("\n");
  const capacity = batt.find((l) => l.startsWith("capacity "))?.split(/\s+/)[1];
  const state = batt.find((l) => l.startsWith("status "))?.split(/\s+/)[1];
  const battery = capacity
    ? { pct: Number(capacity), state: state ?? "", ac: part(out, "ac").trim().split("\n").includes("1") }
    : null;

  const temp = Math.max(0, ...part(out, "temp").trim().split("\n").map(Number).filter(Boolean)) / 1000;

  return {
    host,
    cpu: { total, idle },
    mem: { total: memTotal, used: Math.max(0, memTotal - memAvail), swapTotal, swapUsed: Math.max(0, swapTotal - swapFree) },
    load,
    uptime,
    net: { rx, tx },
    disk,
    battery,
    temp,
  };
}

const gb = (bytes) => `${(bytes / GIB).toFixed(bytes >= 10 * GIB ? 0 : 1)} GB`;
const rate = (bytes) => bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB/s` : `${Math.round(bytes / 1e3)} KB/s`;
const uptimeText = (s) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};
const clamp = (n) => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0));

export default class Vitals extends View {
  init(_props, cx) {
    this.now = null;
    this.cpuHistory = [];
    this.error = null;
    this.busy = false;
    this.prevCpu = null;
    this.prevNet = null;
    this.rates = { rx: 0, tx: 0 };
    if (checking()) return;
    this.sample(cx);
    cx.timer.every(SAMPLE_MS, (cx) => {
      this.sample(cx);
    });
  }

  sample(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", SCRIPT]);
        const next = parse(r.stdout);
        if (this.prevCpu && next.cpu.total > this.prevCpu.total) {
          const dTotal = next.cpu.total - this.prevCpu.total;
          const dIdle = next.cpu.idle - this.prevCpu.idle;
          const used = 100 * (1 - dIdle / dTotal);
          this.cpuHistory = [...this.cpuHistory, clamp(used)].slice(-HISTORY);
        }
        this.prevCpu = next.cpu;
        if (this.prevNet) {
          const seconds = Math.max(0.2, (Date.now() - this.prevNet.at) / 1000);
          this.rates = { rx: Math.max(0, (next.net.rx - this.prevNet.rx) / seconds), tx: Math.max(0, (next.net.tx - this.prevNet.tx) / seconds) };
        }
        this.prevNet = { ...next.net, at: Date.now() };
        this.now = next;
        this.error = null;
      } catch (e) {
        this.error = String(e);
      } finally {
        this.busy = false;
      }
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const s = this.now;
    const cpu = this.cpuHistory.at(-1) ?? null;
    const memPct = s?.mem.total ? (s.mem.used / s.mem.total) * 100 : 0;
    const diskPct = s?.disk?.total ? (s.disk.used / s.disk.total) * 100 : 0;
    const warn = (pct, high = 85) => pct >= 95 ? t.ansi1 : pct >= high ? t.ansi3 : t.accent;
    const batt = s?.battery;

    const iconButton = (id, glyph, label, action) => div().id(id).size(22).flex().items_center().justify_center()
      .rounded(5).text_size(13).text_color(t.muted).cursor_pointer().accessibility_label(label).tooltip(label)
      .hover((h) => h.bg(t.hover).text_color(t.foreground)).on_click(action).child(glyph);

    const bar = (pct, color) => div().h(6).w_full().rounded(3).bg(t.border).overflow_hidden()
      .child(div().h_full().w(`${clamp(pct)}%`).rounded(3).bg(color));

    const section = (title, aside, children) => v_flex().gap(6)
      .child(h_flex().items_center().justify_between()
        .child(div().text_size(11).font_semibold().text_color(t.dim).child(title))
        .when(Boolean(aside), (el) => el.child(div().text_size(11).text_color(t.muted).child(aside))))
      .children(children);

    const line = (left, right, color) => h_flex().items_center().justify_between().text_size(11.5)
      .child(div().text_color(t.muted).child(left))
      .child(div().text_color(color ?? t.foreground).child(right));

    const spark = h_flex().h(20).items_end().gap(1).children(
      Array.from({ length: HISTORY }, (_, i) => {
        const v = this.cpuHistory[i - (HISTORY - this.cpuHistory.length)];
        return div().flex_1().min_w(1).rounded(1)
          .h(v === undefined ? 2 : Math.max(2, Math.round((clamp(v) / 100) * 20)))
          .bg(v === undefined ? t.border : v >= 85 ? t.ansi1 : v >= 70 ? t.ansi3 : t.accent);
      }),
    );

    const remote = machines().filter((m) => m.name);
    const dot = (color) => div().size(6).flex_none().rounded(3).bg(color);
    const machineColor = (state) => state === "ready" ? t.ansi2 : state === "loading" ? t.ansi3 : t.ansi1;

    const header = h_flex().h(46).px(16).gap(8).flex_none().items_center()
      .child(div().text_size(13).font_medium().child("Vitals"))
      .child(div().text_size(11).text_color(t.muted).truncate().child(s?.host ?? "…"))
      .child(div().flex_1())
      .child(iconButton("vitals-refresh", svg("mods/workspace-chrome/refresh.svg").size(13).text_color(t.muted), "Refresh", (_e, cx) => this.sample(cx)))
      .child(iconButton("vitals-close", svg("mods/workspace-chrome/x.svg").size(13), "Hide", () => run("layout.hide", { id: PANEL })));

    const body = v_flex().id("vitals-body").flex_1().min_h(0).overflow_y_scrollbar().px(16).py(12).gap(14)
      .when(Boolean(this.error) && !s, (el) => el.child(div().text_size(11).text_color(t.ansi1).child(this.error)))
      .child(section("CPU", cpu === null ? "…" : `${Math.round(cpu)}%`, [
        spark,
        line("Load", s ? s.load.slice(0, 3).map((n) => n.toFixed(2)).join("  ") : "…"),
      ]))
      .child(section("Memory", s ? `${Math.round(memPct)}%` : "…", [
        bar(memPct, warn(memPct)),
        line("Used", s ? `${gb(s.mem.used)} / ${gb(s.mem.total)}` : "…"),
        line("Swap", s ? (s.mem.swapTotal ? `${gb(s.mem.swapUsed)} / ${gb(s.mem.swapTotal)}` : "none") : "…"),
      ]))
      .child(section("Disk", s?.disk ? `${Math.round(diskPct)}%` : "…", [
        bar(diskPct, warn(diskPct, 90)),
        line("Free", s?.disk ? `${gb(s.disk.free)} of ${gb(s.disk.total)}` : "…"),
      ]))
      .when(Boolean(batt), (el) => el.child(section("Battery", `${batt.pct}%`, [
        bar(batt.pct, batt.pct <= 15 && !batt.ac ? t.ansi1 : batt.ac ? t.ansi2 : t.accent),
        line("State", `${batt.state}${batt.ac ? " · on AC" : ""}`),
      ])))
      .child(section("Network", null, [
        h_flex().gap(18).text_size(11.5)
          .child(h_flex().gap(5).items_center().child(div().text_color(t.ansi6).child("↓")).child(div().child(rate(this.rates.rx))))
          .child(h_flex().gap(5).items_center().child(div().text_color(t.ansi4).child("↑")).child(div().child(rate(this.rates.tx)))),
      ]))
      .child(section("System", s ? `Up ${uptimeText(s.uptime)}` : "…", [
        line("Temperature", s && s.temp > 0 ? `${Math.round(s.temp)}°C` : "n/a"),
      ]))
      .when(remote.length > 0, (el) => el.child(section("Machines", `${remote.length} remote`, remote.map((m) =>
        h_flex().gap(8).items_center().text_size(11.5)
          .child(dot(machineColor(m.layout)))
          .child(div().text_color(t.foreground).child(m.name))
          .child(div().flex_1())
          .child(div().text_color(m.layout === "ready" ? t.muted : machineColor(m.layout)).child(m.layout))))));

    return v_flex().id("vitals").size_full().min_h(0).rounded(10).overflow_hidden()
      .bg(t.background).border_1().border_color(t.border).text_color(t.foreground)
      .child(header).child(body);
  }
}
