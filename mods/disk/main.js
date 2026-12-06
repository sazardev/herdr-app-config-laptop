// Disk: filesystems with bars, swap, the block-device tree, btrfs layout, and
// a folder browser that drills into what really fills the disk (du, one
// level at a time, cached).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { exec, home, theme, checking, window, run, closeOverlay, props, settings } from "herdr";
import { head, iconButton, section, metric, bar, tone, loading, errorBox, body, foot, searchField, matches, chip, NARROW, panelShown, size } from "./ui.js";

const POLL = 60000;
const MAX_ENTRIES = 400;

const STATS = `printf '@@df\\n'; df -B1 --output=source,fstype,size,used,avail,pcent,target 2>/dev/null
printf '@@lsblk\\n'; lsblk -J -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT,MODEL 2>/dev/null
printf '@@btrfs\\n'; btrfs filesystem usage /home 2>/dev/null
printf '@@swap\\n'; free -b; cat /proc/swaps 2>/dev/null`;

// One folder, one level: every direct child with its disk usage (dirs and
// files), plus which of them are folders.
const SCAN = `printf '@@du\\n'; du -x -B1 -a -d 1 -- "$1" 2>/dev/null
printf '@@dirs\\n'; find "$1" -mindepth 1 -maxdepth 1 -type d 2>/dev/null`;

const PSEUDO = new Set(["tmpfs", "devtmpfs", "efivarfs", "squashfs", "proc", "sysfs", "cgroup2", "devpts", "securityfs", "debugfs", "tracefs", "pstore", "bpf", "autofs", "mqueue", "hugetlbfs", "configfs", "fusectl", "ramfs"]);
const SKIP_MOUNT = /^\/(run|dev|sys|proc)(\/|$)/;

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

function fmtSize(n) {
  if (!Number.isFinite(n)) return "–";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n, u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
  return `${v.toFixed(v >= 10 || u === 0 ? 0 : 1)} ${units[u]}`;
}

function parseDf(lines) {
  const rows = [];
  for (const line of lines ?? []) {
    const f = line.trim().split(/\s+/);
    if (f.length < 7 || f[0] === "Filesystem") continue;
    const [source, fstype, sz, used, avail, pcent, ...mount] = f;
    const target = mount.join(" ");
    if (PSEUDO.has(fstype) || SKIP_MOUNT.test(target)) continue;
    rows.push({ source, fstype, size: Number(sz), used: Number(used), avail: Number(avail), pct: Number(String(pcent).replace("%", "")) || 0, target });
  }
  // The same device mounted in several places (btrfs subvolumes): keep the shortest mount.
  const bySource = new Map();
  for (const r of rows) {
    const prev = bySource.get(r.source);
    if (!prev || r.target.length < prev.target.length) bySource.set(r.source, r);
  }
  const mounts = new Map();
  for (const r of rows) mounts.set(r.source, (mounts.get(r.source) ?? 0) + 1);
  return [...bySource.values()].map((r) => ({ ...r, mounts: mounts.get(r.source) ?? 1 }));
}

function flattenDevices(nodes, depth = 0, out = []) {
  for (const n of nodes ?? []) {
    out.push({ ...n, depth });
    flattenDevices(n.children, depth + 1, out);
  }
  return out;
}

function parseSwap(lines, swaps) {
  const line = (lines ?? []).find((l) => l.startsWith("Swap:"));
  if (!line) return null;
  const [, total, used, free] = line.trim().split(/\s+/).map(Number);
  return { total, used, free, devices: (swaps ?? []).slice(1).map((l) => l.trim().split(/\s+/)[0]) };
}

function parseBtrfs(lines) {
  const fields = {};
  for (const line of lines ?? []) {
    const m = /^\s*([A-Za-z ()]+):\s+([\d.]+[KMGTP]?i?B)/.exec(line);
    if (m && !fields[m[1].trim()]) fields[m[1].trim()] = m[2];
  }
  return ["Device size", "Used", "Free (estimated)", "Data ratio", "Metadata ratio"].map((k) => [k, fields[k]]).filter(([, v]) => v);
}

export default class Disk extends View {
  init(_props, cx) {
    this.stats = null;
    this.error = null;
    this.loading = false;
    this.path = home();
    this.cache = {}; // folder -> { at, total, entries }
    this.scanning = false;
    this.scanError = null;
    this.scanFor = null; // the folder being scanned
    this.copied = null;
    this.width = 368;
    this.filter = "";
    this.search = InputState.new({ placeholder: "Filter this folder…" });
    this.search.on("change", (_e, cx) => {
      this.filter = this.search.value();
      cx.notify();
    });
    if (checking()) return;
    this.loadStats(cx);
    this.ensureScan(cx);
    cx.timer.every(POLL, (cx) => {
      if (window()?.visible && (props()?.overlay || panelShown("disk"))) this.loadStats(cx);
    });
  }

  loadStats(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", STATS], { timeout: 30000 });
        if (r.stdout === this.lastRaw && this.stats) return; // nothing changed: no redraw
        this.lastRaw = r.stdout;
        const sec = sections(r.stdout);
        this.stats = {
          filesystems: parseDf(sec.df),
          devices: flattenDevices(JSON.parse((sec.lsblk ?? []).join("\n") || "{}").blockdevices),
          btrfs: parseBtrfs(sec.btrfs),
          swap: parseSwap(sec.swap),
        };
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  ensureScan(cx, force = false) {
    const path = this.path;
    const cached = this.cache[path];
    if (!force && cached) return;
    if (this.scanning && this.scanFor === path) return;
    this.scanning = true;
    this.scanFor = path;
    this.scanError = null;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", SCAN, "sh", path], { timeout: 120000 });
        if (this.path !== path) return;
        const sec = sections(r.stdout);
        const dirs = new Set(sec.dirs ?? []);
        const lines = (sec.du ?? []).map((l) => /^(\d+)\t(.*)$/.exec(l)).filter(Boolean).map((m) => ({ size: Number(m[1]), full: m[2] }));
        const base = lines.find((l) => l.full === path) ?? lines[lines.length - 1];
        const total = base?.size ?? 0;
        const entries = lines
          .filter((l) => l.full !== path && !l.full.slice(path.length + 1).includes("/"))
          .map((l) => ({ name: l.full.slice(path.length + 1), path: l.full, size: l.size, dir: dirs.has(l.full) }))
          .sort((a, b) => Number(b.dir) - Number(a.dir) || b.size - a.size)
          .slice(0, MAX_ENTRIES);
        this.cache[path] = { at: Date.now(), total, entries };
        // Keep the session's cache small: the most recent folders only.
        const keys = Object.keys(this.cache);
        if (keys.length > 16) {
          keys.sort((a, b) => this.cache[a].at - this.cache[b].at);
          for (const old of keys.slice(0, keys.length - 16)) delete this.cache[old];
        }
      } catch (e) {
        if (this.path === path) this.scanError = String(e?.message ?? e);
      } finally {
        this.scanning = false;
        cx.notify();
      }
    });
  }

  go(path, cx) {
    if (!path || (path === "/" && this.path === "/")) return;
    this.path = path;
    this.ensureScan(cx);
    cx.notify();
  }

  copy(text, cx) {
    cx.write_to_clipboard(text);
    this.copied = text;
    cx.timer.after(1200, (cx) => {
      if (this.copied !== text) return;
      this.copied = null;
      cx.notify();
    });
    cx.notify();
  }

  hide() {
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    else run("layout.hide", { id: "panel" });
  }

  // ---- pieces ---------------------------------------------------------------

  usageRow(t, { id, label, tag, size: total, used, pct, extra, tooltip }) {
    return v_flex().id(id).gap(2).px(8)
      .child(h_flex().h(18).gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(size.row).font_medium().child(label))
        .when(Boolean(tag), (el) => el.child(div().flex_none().text_size(size.meta).text_color(t.dim).child(tag)))
        .child(div().flex_none().text_size(size.meta).text_color(t.dim).child(`${Math.round(pct)}%`)))
      .child(h_flex().h(12).gap(6).items_center()
        .child(bar(t, pct, tone(t, pct)))
        .child(div().flex_none().text_size(size.micro).text_color(t.dim).child(`${fmtSize(used)} / ${fmtSize(total)}`)))
      .child(h_flex().h(12).gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(size.micro).text_color(t.dim).tooltip(tooltip ?? "").child(extra)));
  }

  filesystems(t) {
    const list = this.stats?.filesystems ?? [];
    if (!list.length) return div().px(8).text_size(size.second).text_color(t.dim).child("No filesystems.");
    return v_flex().gap(6).children(list.map((f) => this.usageRow(t, {
      id: `disk-fs-${f.target}`,
      label: f.target,
      tag: f.fstype,
      size: f.size,
      used: f.used,
      free: f.avail,
      pct: f.pct,
      extra: `${fmtSize(f.avail)} free · ${f.source}${f.mounts > 1 ? ` · +${f.mounts - 1}` : ""}`,
      tooltip: `${f.source} · ${f.fstype}\n${f.mounts} mount${f.mounts === 1 ? "" : "s"}`,
    })));
  }

  swap(t) {
    const s = this.stats?.swap;
    if (!s || !s.total) return v_flex();
    return this.usageRow(t, {
      id: "disk-swap",
      label: "Swap",
      tag: "",
      size: s.total,
      used: s.used,
      free: s.free,
      pct: (s.used / s.total) * 100,
      extra: (s.devices ?? []).length ? (s.devices ?? []).join(" · ") : "no swap devices",
      tooltip: (s.devices ?? []).join("\n"),
    });
  }

  devices(t) {
    const list = this.stats?.devices ?? [];
    if (!list.length) return v_flex();
    return v_flex().gap(1).children(list.map((d) =>
      h_flex().id(`disk-dev-${d.name}`).h(22).flex_none().px(8).gap(6).items_center().rounded(6).hover((s) => s.bg(t.hover))
        .tooltip(d.model || d.name)
        .child(div().w(d.depth * 10).flex_none())
        .child(div().flex_none().text_size(size.second).text_color(d.type === "disk" ? t.foreground : d.type === "part" ? t.muted : t.dim).child(d.name))
        .child(div().flex_none().text_size(size.micro).text_color(t.dim).child(d.size ?? ""))
        .when(Boolean(d.fstype), (el) => el.child(div().flex_none().text_size(size.micro).text_color(t.ansi6).child(d.fstype)))
        .when(Boolean(d.mountpoint), (el) => el.child(div().min_w(0).truncate().text_size(size.micro).text_color(t.accent).child(d.mountpoint)))));
  }

  btrfs(t) {
    const rows = this.stats?.btrfs ?? [];
    if (!rows.length) return v_flex();
    return v_flex().px(8).children(rows.map(([k, v]) => metric(t, k, v)));
  }

  breadcrumb(t, cx) {
    const homePath = home();
    const inHome = this.path === homePath || this.path.startsWith(`${homePath}/`);
    const rest = inHome ? this.path.slice(homePath.length) : this.path;
    const parts = [{ label: inHome ? "~" : "/", path: inHome ? homePath : "/" }];
    let acc = inHome ? homePath : "";
    for (const seg of rest.split("/").filter(Boolean)) {
      acc = acc === "/" ? `/${seg}` : `${acc}/${seg}`;
      parts.push({ label: seg, path: acc });
    }
    return h_flex().id("disk-crumbs").h(24).flex_none().gap(1).items_center().overflow_x_scroll().children(
      parts.map((p, i) =>
        h_flex().id(`disk-crumb-${i}`).h(18).px(4).flex_none().items_center().rounded(4).text_size(size.meta)
          .when(i === parts.length - 1, (el) => el.text_color(t.foreground).bg(t.hover))
          .when(i !== parts.length - 1, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)))
          .on_click((_e, cx) => this.go(p.path, cx))
          .child(p.label === "/" ? "root" : p.label)),
    );
  }

  browser(t, cx) {
    const current = this.cache[this.path];
    const scanning = this.scanning && this.scanFor === this.path;
    const all = current?.entries ?? [];
    const entries = all.filter((e) => matches(this.filter, e.name));
    const max = Math.max(1, ...entries.map((e) => e.size));
    const narrow = this.narrow;
    return v_flex().gap(1)
      .child(section(t, "Folders",
        current ? `${entries.length} items · ${fmtSize(current.total)}` : "",
        h_flex().gap(2).items_center()
          .child(chip(t, "disk-copy-path", "copy", (_e, cx) => this.copy(this.path, cx)))
          .child(iconButton(t, "disk-terminal", svg("mods/workspace-chrome/terminal.svg").size(12), "Terminal here",
            () => run("terminal.open", { folder: this.path })))
          .child(iconButton(t, "disk-rescan", svg("mods/workspace-chrome/refresh.svg").size(12), "Scan again", (_e, cx) => this.ensureScan(cx, true), scanning))))
      .child(this.breadcrumb(t, cx))
      .when(Boolean(current), (el) => el.child(searchField(t, this.search)))
      .when(Boolean(this.scanError), (el) => el.child(div().px(8).py(2).text_size(size.meta).text_color(t.blocked).child(this.scanError)))
      .when(scanning && !current, (el) => el.child(h_flex().h(24).px(8).gap(6).items_center()
        .child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.accent).spin(900))
        .child(div().text_size(size.meta).text_color(t.dim).loop("opacity", { from: 0.55, to: 1, period: 1400 }).child("Measuring"))
        .child(div().text_size(size.meta).text_color(t.dim).frames([".", "..", "...", "...."], 320))))
      .when(!scanning && !current && !this.scanError, (el) => el.child(div().px(8).py(2).text_size(size.meta).text_color(t.dim).child("Empty folder.")))
      .when(entries.length === 0 && Boolean(current), (el) => el.child(div().px(8).py(2).text_size(size.meta).text_color(t.dim)
        .child(all.length ? "Nothing matches the filter." : "Empty folder.")))
      .children(entries.map((e) =>
        h_flex().id(`disk-entry-${e.path}`).h(28).flex_none().px(8).gap(6).items_center().rounded(7).cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .tooltip(`${e.path}\n${fmtSize(e.size)}${e.dir ? "\nClick to open" : "\nClick to copy the path"}`)          .on_click((_e, cx) => e.dir ? this.go(e.path, cx) : this.copy(e.path, cx))
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            this.copy(e.path, cx);
          })
          .child(svg(`mods/workspace-chrome/${e.dir ? "folder" : "file-text"}.svg`).size(12).flex_none().text_color(e.dir ? t.muted : t.dim))
          .child(div().flex_1().min_w(0).truncate().text_size(12).child(this.copied === e.path ? "copied" : e.name))
          .when(!narrow, (el) => el.child(bar(t, (e.size / max) * 100, e.dir ? t.accent : t.ansi4).w(28).flex_none()))
          .child(div().flex_none().text_size(size.micro).text_color(t.dim).child(fmtSize(e.size)))));
  }

  render(cx) {
    const t = theme();
    this.narrow = this.width / (settings().zoom || 1) < NARROW;
    const root = this.stats?.filesystems?.find((f) => f.target === "/");
    const list = body("disk-body");
    if (this.error && !this.stats) {
      list.child(errorBox(t, "Couldn't read the disks", this.error,
        [iconButton(t, "disk-retry", svg("mods/workspace-chrome/refresh.svg").size(12), "Try again", (_e, cx) => this.loadStats(cx))]));
    } else if (!this.stats) {
      list.child(loading(t, "Reading disks…"));
    } else {
      list
        .child(section(t, "Filesystems"))
        .child(this.filesystems(t))
        .child(section(t, "Swap"))
        .child(this.swap(t))
        .child(this.browser(t, cx))
        .child(section(t, "Devices"))
        .child(this.devices(t))
        .when(this.stats.btrfs.length > 0, (el) => el.child(section(t, "Btrfs")))
        .when(this.stats.btrfs.length > 0, (el) => el.child(this.btrfs(t)));
    }
    return v_flex().id("disk").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .child(head(t, {
        icon: "mods/disk/icon.svg",
        title: "Disk",
        aside: root ? `${root.pct}%` : "",
        buttons: [
          iconButton(t, "disk-refresh", svg("mods/workspace-chrome/refresh.svg").size(13), "Refresh",
            (_e, cx) => { this.loadStats(cx); this.ensureScan(cx, true); }, this.loading),
        ],
      }))
      .child(list)
      .child(foot(t,
        this.cache[this.path] ? `${this.cache[this.path].entries.length} items · ${fmtSize(this.cache[this.path].total)}` : "",
        this.copied ? "Copied" : ""));
  }
}
