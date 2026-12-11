// Vitals: CPU, memory, disk, battery, network and machine status in the side
// panel. One cheap shell read per sample; it pauses while the page is hidden.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, theme, checking, run, machines } from "herdr";
import { closeOwnPane, head, iconButton, section, metric, bar, tone, dot, body, foot, errorBox, panelShown, size } from "./ui.js";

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
      if (panelShown("vitals")) this.sample(cx);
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
        const line = String(e).split("\n")[0].trim();
        this.error = line.length > 180 ? `${line.slice(0, 180)}…` : line;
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
    const batt = s?.battery;

    const spark = h_flex().h(20).items_end().gap(1).children(
      Array.from({ length: HISTORY }, (_, i) => {
        const v = this.cpuHistory[i - (HISTORY - this.cpuHistory.length)];
        return div().flex_1().min_w(1).rounded(1)
          .h(v === undefined ? 2 : Math.max(2, Math.round((clamp(v) / 100) * 20)))
          .spring("height", { response: 180, damping: 1 })
          .bg(v === undefined ? t.hover : tone(t, v));
      }),
    );

    const remote = machines().filter((m) => m.name);
    const machineColor = (state) => state === "ready" ? t.ansi2 : state === "loading" ? t.ansi3 : t.ansi1;

    const group = (...children) => v_flex().gap(2).children(children);
    const barRow = (pct) => h_flex().h(16).items_center().child(bar(t, pct, tone(t, pct)));

    return v_flex().id("vitals").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .child(head(t, {
        icon: "mods/icon-tabs/vitals.svg",
        title: "Vitals",
        aside: s?.host ?? "",
        buttons: [
          iconButton(t, "vitals-refresh", svg("mods/github/icons/refresh.svg").size(13), "Refresh", (_e, cx) => this.sample(cx), this.busy),
          iconButton(t, "vitals-close", svg("mods/workspace-chrome/x.svg").size(13), "Close pane", () => closeOwnPane("vitals")),
        ],
      }))
      .child(body("vitals-body").child(v_flex().px(8).gap(12).children([
        ...(this.error && !s ? [errorBox(t, "Couldn't read vitals", this.error)] : []),
        group(
          section(t, "CPU", cpu === null ? "…" : `${Math.round(cpu)}%`),
          spark,
          metric(t, "Load", s ? s.load.slice(0, 3).map((n) => n.toFixed(2)).join("  ") : "…"),
        ),
        group(
          section(t, "Memory", s ? `${Math.round(memPct)}%` : "…"),
          barRow(memPct),
          metric(t, "Used", s ? `${gb(s.mem.used)} / ${gb(s.mem.total)}` : "…"),
          metric(t, "Swap", s ? (s.mem.swapTotal ? `${gb(s.mem.swapUsed)} / ${gb(s.mem.swapTotal)}` : "none") : "…"),
        ),
        group(
          section(t, "Disk", s?.disk ? `${Math.round(diskPct)}%` : "…"),
          barRow(diskPct),
          metric(t, "Free", s?.disk ? `${gb(s.disk.free)} of ${gb(s.disk.total)}` : "…"),
        ),
        ...(batt ? [group(
          section(t, "Battery", `${batt.pct}%`),
          h_flex().h(16).items_center().child(bar(t, batt.pct, batt.pct <= 15 && !batt.ac ? t.ansi1 : batt.ac ? t.ansi2 : tone(t, batt.pct))),
          metric(t, "State", `${batt.state}${batt.ac ? " · on AC" : ""}`),
        )] : []),
        group(
          section(t, "Network", ""),
          metric(t, "↓ Download", rate(this.rates.rx), t.ansi6),
          metric(t, "↑ Upload", rate(this.rates.tx), t.ansi4),
        ),
        group(
          section(t, "System", ""),
          metric(t, "Temperature", s && s.temp > 0 ? `${Math.round(s.temp)}°C` : "n/a"),
        ),
        ...(remote.length ? [group(
          section(t, "Machines", `${remote.length} remote`),
          ...remote.map((m) => h_flex().h(20).gap(8).items_center()
            .child(dot(t, machineColor(m.layout)))
            .child(div().flex_1().min_w(0).truncate().text_size(size.second).text_color(t.foreground).tooltip(m.name).child(m.name))
            .child(div().flex_none().text_size(size.second).text_color(m.layout === "ready" ? t.muted : machineColor(m.layout)).child(m.layout))),
        )] : []),
      ])))
      .child(foot(t, s ? `Up ${uptimeText(s.uptime)}` : "", batt ? `${batt.pct}%${batt.ac ? " · AC" : ""}` : ""));
  }
}
