// Docker Pro: the whole engine in one panel. Usage at a glance, containers
// with live CPU/memory and a tiny history, per-container inspect and logs,
// start/stop/restart, images, volumes and networks. Look: the Omarchy
// sidebar's (13/12.5/11 type, 28 px rows, rounded(7) hovers, dim headings,
// no card borders), adapted to the panel's width.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, theme, checking, window, run, closeOverlay, props, settings } from "herdr";
import { closeOwnPane,
  head as kitHead, iconButton as kitIconButton, section, metric as kitMetric,
  dot as kitDot, chip, empty, loading, errorBox, body as kitBody, foot, searchField, matches, NARROW, panelShown, size,
} from "./ui.js";

const POLL = 7000;
const HISTORY = 24;

const SECTIONS = [
  ["containers", "Containers"],
  ["images", "Images"],
  ["volumes", "Volumes"],
  ["networks", "Networks"],
];

// One shell round: the daemon check first, then tagged JSON. `stats` (about a
// second) only runs when the containers view is open and something runs;
// `system df` only every few rounds.
const script = (withStats, withDf) => `if ! docker info >/dev/null 2>&1; then
  printf '@@error\\n'
  docker info 2>&1 | head -n 2
  exit 0
fi
printf '@@version\\n'; docker version --format '{{.Server.Version}}' 2>/dev/null
printf '@@ps\\n'; docker ps -a --format '{{json .}}' 2>/dev/null
printf '@@stats\\n'; ${withStats ? "if docker ps -q 2>/dev/null | head -n 1 | grep -q .; then docker stats --no-stream --format '{{json .}}' 2>/dev/null; fi" : "true"}
printf '@@images\\n'; docker images --format '{{json .}}' 2>/dev/null
printf '@@volumes\\n'; docker volume ls --format '{{json .}}' 2>/dev/null
printf '@@networks\\n'; docker network ls --format '{{json .}}' 2>/dev/null
printf '@@df\\n'; ${withDf ? "docker system df --format '{{json .}}' 2>/dev/null" : "true"}`;

// The detail round: inspect plus the last `tail` log lines, colors and all.
const detailScript = (tail) => `printf '@@inspect\\n'; docker inspect "$1" 2>/dev/null
printf '@@logs\\n'; docker logs --tail ${tail} "$1" 2>&1`;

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

function jsonLines(lines) {
  const out = [];
  for (const line of lines ?? []) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch {}
  }
  return out;
}

const stateColor = (t, state) =>
  state === "running" ? t.ansi2
    : state === "paused" ? t.ansi3
      : state === "restarting" ? t.ansi1
        : state === "created" ? t.ansi4
          : t.dim;

const healthColor = (t, health) =>
  health === "healthy" ? t.ansi2 : health === "unhealthy" ? t.ansi1 : t.ansi3;

const short = (s, n) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s ?? "");

const ago = (iso) => {
  if (!iso || iso.startsWith("0001")) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!Number.isFinite(s) || s < 0) return "";
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
};

export default class DockerPro extends View {
  init(_props, cx) {
    this.section = localStorage.getItem("dock.section") ?? "containers";
    this.data = null;
    this.error = null;
    this.loading = false;
    this.detailBusy = false;
    this.expanded = null; // container id open under its row
    this.detail = null; // docker inspect of it
    this.logs = null;
    this.history = {}; // container name -> CPU% samples
    this.armed = null; // { action, id, at }: the second click runs it
    this.busy = null; // action in flight
    this.note = null;
    this.copied = null;
    this.tail = Number(localStorage.getItem("dock.tail") ?? 120); // log lines asked of docker
    this.copiedLine = null;
    this.updatedAt = null;
    this.width = 368;
    this.filter = "";
    this.search = InputState.new({ placeholder: "Filter containers, images…" });
    this.search.on("change", (_e, cx) => {
      this.filter = this.search.value();
      cx.notify();
    });
    if (checking()) return;
    this.load(cx);
    cx.timer.every(POLL, (cx) => {
      if (!window()?.visible || !(props()?.overlay || panelShown("docker-pro"))) return;
      this.load(cx);
      if (this.expanded) this.loadDetail(this.expanded, cx, true);
    });
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    // Stats are the slow part: only for the containers view, and df now and then.
    const withStats = this.section === "containers";
    const withDf = ((this.dfTick = (this.dfTick ?? 4) + 1) % 5) === 0;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", script(withStats, withDf)], { timeout: 60000 });
        const sec = sections(r.stdout);
        if (sec.error) throw new Error(sec.error.join(" ").trim() || "Docker is not answering");
        const containers = jsonLines(sec.ps);
        const stats = new Map(jsonLines(sec.stats).map((s) => [s.Name, s]));
        const before = new Map((this.data?.containers ?? []).map((c) => [c.ID, c._stats]));
        for (const c of containers) {
          // Keep the last reading when this round skipped stats.
          c._stats = stats.get(c.Names) ?? before.get(c.ID) ?? null;
          if (c.State !== "running" || !stats.has(c.Names)) continue;
          const cpu = parseFloat(c._stats.CPUPerc) || 0;
          const h = this.history[c.Names] ?? (this.history[c.Names] = []);
          h.push(cpu);
          if (h.length > HISTORY) h.shift();
        }
        const df = jsonLines(sec.df);
        this.data = {
          version: (sec.version ?? [])[0] || this.data?.version || "",
          containers,
          images: jsonLines(sec.images),
          volumes: jsonLines(sec.volumes),
          networks: jsonLines(sec.networks),
          df: df.length ? df : this.data?.df ?? [],
        };
        this.updatedAt = Date.now();
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  loadDetail(id, cx, quiet) {
    if (this.detailBusy) return;
    this.detailBusy = true;
    if (!quiet) { this.detail = null; this.logs = null; }
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", detailScript(this.tail), "sh", id], { timeout: 30000 });
        const sec = sections(r.stdout);
        const raw = (sec.inspect ?? []).join("\n").trim();
        this.detail = raw ? JSON.parse(raw)[0] : null;
        this.logs = (sec.logs ?? []).map(plain);
      } catch (e) {
        this.note = String(e?.message ?? e);
      } finally {
        this.detailBusy = false;
        cx.notify();
      }
    });
  }

  toggle(c, cx) {
    if (this.expanded === c.ID) {
      this.expanded = null;
      this.detail = null;
      this.logs = null;
      cx.notify();
      return;
    }
    this.expanded = c.ID;
    this.armed = null;
    this.loadDetail(c.ID, cx, false);
    cx.notify();
  }

  act(action, id, cx) {
    if (this.busy) return;
    const risky = action === "stop" || action === "restart";
    if (risky && this.armed?.id !== id) {
      this.armed = { action, id, at: Date.now() };
      cx.timer.after(3000, (cx) => {
        if (this.armed?.id !== id) return;
        this.armed = null;
        cx.notify();
      });
      cx.notify();
      return;
    }
    this.armed = null;
    this.busy = `${action}:${id}`;
    this.note = null;
    cx.spawn(async (cx) => {
      const r = await exec("docker", [action, id]).catch((e) => ({ code: 1, stderr: String(e), stdout: "" }));
      if (r.code !== 0) this.note = `${action}: ${(r.stderr || r.stdout).trim().split("\n")[0] || "didn't work"}`;
      this.busy = null;
      this.load(cx);
      if (this.expanded === id) this.loadDetail(id, cx, true);
      cx.notify();
    });
  }

  copyLogs(cx) {
    const text = (this.logs ?? []).join("\n");
    if (!text) return;
    this.flashCopy(text, cx);
  }

  // Copy to the clipboard and say "Copied" in the footer for a moment.
  flashCopy(text, cx) {
    cx.write_to_clipboard(text);
    this.copied = Date.now();
    cx.timer.after(1200, (cx) => {
      if (!this.copied) return;
      this.copied = null;
      cx.notify();
    });
    cx.notify();
  }

  hide() {
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    else closeOwnPane("docker-pro");
  }

  // ---- small pieces ---------------------------------------------------------

  iconButton(t, id, glyph, label, action, busy = false) {
    return kitIconButton(t, id, glyph, label, action, busy);
  }

  heading(t, title, aside) {
    return section(t, title, aside);
  }

  metric(t, label, value, color) {
    return kitMetric(t, label, value, color);
  }

  dot(t, color) {
    return kitDot(t, color);
  }

  // CPU% of the last samples as 12 tiny bars (max 100%).
  spark(t, name) {
    const h = (this.history[name] ?? []).slice(-12);
    return h_flex().h(10).w(24).flex_none().items_end().gap(1).children(
      Array.from({ length: 12 }, (_, i) => {
        const v = h[i - (12 - h.length)];
        return div().flex_1().min_w(1).rounded(1)
          .h(v === undefined ? 1 : Math.max(1, Math.round((Math.min(100, v) / 100) * 10)))
          .bg(v === undefined ? t.hover : v >= 80 ? t.ansi1 : v >= 40 ? t.ansi3 : t.accent)
          .spring("height", { response: 180, damping: 1 });
      }),
    );
  }

  pills(t, cx) {
    const d = this.data;
    const counts = {
      containers: d?.containers.length ?? 0,
      images: d?.images.length ?? 0,
      volumes: d?.volumes.length ?? 0,
      networks: d?.networks.length ?? 0,
    };
    return h_flex().id("dp-pills").h(26).flex_none().px(8).gap(2).children(
      SECTIONS.map(([id, label]) =>
        chip(t, `dp-tab-${id}`, `${label} ${counts[id]}`, (_e, cx) => {
          this.section = id;
          localStorage.setItem("dock.section", id);
          cx.notify();
        }, this.section === id)),
    );
  }

  sparkOrStats(t, c) {
    if (c.State !== "running") return div();
    const s = c._stats;
    return h_flex().flex_none().gap(6).items_center()
      .when(!this.narrow, (el) => el.child(this.spark(t, c.Names)))
      .child(div().flex_none().text_size(size.meta).text_color(t.muted)
        .child(`${(s?.CPUPerc ?? "0%").replace("%", "")}% · ${s?.MemPerc ?? "0%"}`));
  }

  // ---- containers -----------------------------------------------------------

  actionButton(t, id, action, label, enabled, cx) {
    const armed = this.armed?.id === id && this.armed?.action === action;
    const busy = this.busy === `${action}:${id}`;
    return h_flex().id(`dp-act-${action}-${id}`).h(20).px(5).flex_none().items_center().rounded(4)
      .text_size(10.5).cursor_pointer()
      .when(armed, (el) => el.bg(t.blocked).text_color(t.background).loop("opacity", { from: 0.6, to: 1, period: 800 }))
      .when(!armed, (el) => el.bg(t.hover).text_color(t.muted).hover((s) => s.bg(t.selected).text_color(t.foreground)))
      .when(!enabled, (el) => el.opacity(0.4))
      .when(busy, (el) => el.opacity(0.6))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => enabled && !busy && this.act(action, id, cx))
      .child(armed ? `${action}?` : label);
  }

  // A log tail choice (120/500/1000 lines): it re-reads the logs right away.
  tailPill(t, n, cx) {
    return div().id(`dp-tail-${n}`).h(16).px(4).flex().items_center().rounded(3).text_size(10).cursor_pointer()
      .when(this.tail === n, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(this.tail !== n, (el) => el.text_color(t.dim).hover((s) => s.text_color(t.foreground)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        this.tail = n;
        localStorage.setItem("dock.tail", String(n));
        if (this.expanded) this.loadDetail(this.expanded, cx, false);
        cx.notify();
      })
      .child(String(n));
  }

  // A detail value you can copy (image, command, networks…).
  copyMetric(t, id, label, value) {
    if (!value) return div();
    return h_flex().id(`dp-copyv-${id}`).h(20).items_center().gap(8).rounded(4).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip("Click to copy")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.write_to_clipboard(value);
        this.copiedLine = id;
        cx.timer.after(1200, (cx) => {
          if (this.copiedLine !== id) return;
          this.copiedLine = null;
          cx.notify();
        });
        cx.notify();
      })
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(label))
      .child(div().flex_none().max_w(170).truncate().text_size(11.5).text_color(t.foreground)
        .child(this.copiedLine === id ? "copied" : value));
  }

  // Log lines read their level by color; right-click copies one.
  logColor(t, line) {
    if (/\b(error|fatal|panic|failed|cannot|denied)\b/i.test(line)) return t.ansi1;
    if (/\b(warn|warning|retry|timeout)\b/i.test(line)) return t.ansi3;
    if (/\b(success|started|ready|listening|complete)\b/i.test(line)) return t.ansi2;
    return t.muted;
  }

  expandedBlock(t, c, cx) {
    const d = this.detail;
    const info = d && d.Id === c.ID || d?.Id?.startsWith(c.ID) ? d : null;
    const running = c.State === "running";
    const paused = c.State === "paused";
    const up = running || paused;
    const lines = (this.logs ?? []).slice(-40);
    const stop = (_e, cx) => cx.stop_propagation();
    return v_flex().id(`dp-x-${c.ID}`).pl(15).pr(8).pb(5).gap(4)
      .child(h_flex().gap(4).items_center()
        .when(up, (el) => el.child(this.actionButton(t, c.ID, "stop", "Stop", true, cx)))
        .when(!up, (el) => el.child(this.actionButton(t, c.ID, "start", "Start", true, cx)))
        .when(up, (el) => el.child(this.actionButton(t, c.ID, "restart", "Restart", true, cx)))
        .when(running, (el) => el.child(this.actionButton(t, c.ID, "pause", "Pause", true, cx)))
        .when(paused, (el) => el.child(this.actionButton(t, c.ID, "unpause", "Unpause", true, cx)))
        .when(running, (el) => el.child(h_flex().id(`dp-shell-${c.ID}`).h(20).px(5).flex_none().items_center().rounded(4)
          .text_size(10.5).bg(t.hover).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.selected).text_color(t.foreground))
          .tooltip("Open a terminal inside this container (docker exec)")
          .on_mouse_down("left", stop)
          .on_click(() => run("terminal.open", { argv: ["docker", "exec", "-it", c.ID, "sh"], name: short(c.Names, 18) }))
          .child("Shell")))
        .child(div().flex_1())
        .child(h_flex().id(`dp-copy-${c.ID}`).h(20).px(5).flex_none().items_center().rounded(4)
          .text_size(10.5).text_color(t.dim).bg(t.hover).cursor_pointer().hover((s) => s.bg(t.selected).text_color(t.foreground))
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => this.copyLogs(cx))
          .child(this.copied ? "Copied" : "Copy logs")))
      .when(Boolean(c.Ports), (el) => el.child(this.metric(t, "Ports", c.Ports)))
      .when(!info, (el) => el.child(h_flex().h(20).gap(6).items_center()
        .child(svg("mods/workspace-chrome/spinner.svg").size(11).text_color(t.accent).spin(900))
        .child(div().text_size(size.meta).text_color(t.dim).loop("opacity", { from: 0.55, to: 1, period: 1400 }).child("Reading details"))))
      .when(Boolean(info), (el) => el
        .child(this.copyMetric(t, "image", "Image", info.Config?.Image ?? ""))
        .child(this.copyMetric(t, "cmd", "Command", short([...(info.Config?.Entrypoint ?? []), ...(info.Config?.Cmd ?? [])].join(" "), 40)))
        .child(this.metric(t, "Restart", info.HostConfig?.RestartPolicy?.Name ?? "no"))
        .when(Boolean(info.State?.Health), (el) => el.child(this.metric(t, "Health", info.State.Health.Status, healthColor(t, info.State.Health.Status))))
        .when(running, (el) => el.child(this.metric(t, "Up since", ago(info.State?.StartedAt))))
        .when(!running, (el) => el.child(this.metric(t, "Exit code", String(info.State?.ExitCode ?? ""), (info.State?.ExitCode ?? 0) ? t.ansi1 : t.muted)))
        .child(this.metric(t, "Mounts", String(info.Mounts?.length ?? 0)))
        .child(this.copyMetric(t, "net", "Networks", Object.keys(info.NetworkSettings?.Networks ?? {}).join(", ")))
        .child(this.copyMetric(t, "id", "ID", c.ID))
        .child(this.metric(t, "Env vars", String(info.Config?.Env?.length ?? 0))))
      .when(Boolean(this.logs), (el) => el.child(v_flex().id(`dp-logs-${c.ID}`).mt(2).gap(0)
        .child(h_flex().h(18).gap(4).items_center()
          .child(div().text_size(10.5).font_medium().text_color(t.dim).child("Logs"))
          .child(div().flex_1())
          .child(this.tailPill(t, 120, cx))
          .child(this.tailPill(t, 500, cx))
          .child(this.tailPill(t, 1000, cx)))
        .when(lines.length === 0, (btn) => btn.child(div().text_size(10.5).text_color(t.dim).child("No logs.")))
        .children(lines.map((line, i) =>
          div().id(`dp-log-${c.ID}-${i}`).text_size(10.5).line_height("14px").text_color(this.logColor(t, line))
            .truncate().tooltip(`${line}\nRight-click to copy`).child(line || " ")
            .on_mouse_down("right", (_e, cx) => {
              cx.stop_propagation();
              cx.write_to_clipboard(line);
            })))));
  }

  containerRow(t, c, cx) {
    const expanded = this.expanded === c.ID;
    const running = c.State === "running";
    const health = c.HealthStatus && c.HealthStatus !== "none" ? c.HealthStatus : null;
    const image = c.Image ?? "";
    const right = running ? c.RunningFor : (c.Status ?? c.State ?? "");
    return v_flex().id(`dp-c-${c.ID}`).flex_none().px(8).py(2).rounded(7)
      .spring("height", { response: 210, damping: 1 })
      .when(!expanded, (el) => el.hover((s) => s.bg(t.hover)))
      .when(expanded, (el) => el.bg(t.surface))
      .cursor_pointer().on_click((_e, cx) => this.toggle(c, cx))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.flashCopy(c.Names ?? c.ID, cx);
      })
      .child(h_flex().h(20).gap(7).items_center()
        .child(this.dot(t, stateColor(t, c.State)))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(c.Names ?? c.ID))
        .when(Boolean(health), (el) => el.child(this.dot(t, healthColor(t, health)).tooltip(`health: ${health}`)))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).tooltip(c.Status ?? "").child(right ?? "")))
      .child(h_flex().h(16).pl(13).gap(7).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).tooltip(image).child(image))
        .child(this.sparkOrStats(t, c)))
      .when(expanded, (el) => el.child(this.expandedBlock(t, c, cx)));
  }

  containers(t, cx) {
    const list = (this.data?.containers ?? [])
      .filter((c) => matches(this.filter, c.Names, c.Image, c.State))
      .sort((a, b) => (a.State === "running" ? 0 : 1) - (b.State === "running" ? 0 : 1) || (a.Names ?? "").localeCompare(b.Names ?? ""));
    if (!list.length) return this.emptyNote(t, this.data?.containers.length ? "Nothing matches the filter." : "No containers.");
    // Compose projects first (the label docker writes), each group under its name.
    const groups = new Map();
    for (const c of list) {
      const project = /com\.docker\.compose\.project=([^,]+)/.exec(c.Labels ?? "")?.[1] ?? "";
      if (!groups.has(project)) groups.set(project, []);
      groups.get(project).push(c);
    }
    const out = [];
    for (const [project, items] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (project) out.push(h_flex().id(`dp-group-${project}`).h(20).px(8).gap(5).items_center().text_size(10.5).text_color(t.dim)
        .child(svg("mods/workspace-chrome/layers.svg").size(10))
        .child(div().min_w(0).truncate().child(`compose · ${project}`)));
      out.push(...items.map((c) => this.containerRow(t, c, cx)));
    }
    return v_flex().gap(1).children(out);
  }

  // ---- images / volumes / networks -----------------------------------------

  imageRow(t, img, cx) {
    const ref = `${img.Repository}:${img.Tag}`;
    const dangling = img.Repository === "<none>" || img.Tag === "<none>";
    return h_flex().id(`dp-img-${img.ID}-${img.Tag}`).h(28).flex_none().px(8).gap(7).items_center().rounded(7)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(`${ref}\n${img.ID}\nCreated ${img.CreatedSince}`)
      .on_click((_e, cx) => {
        this.flashCopy(ref, cx);
      })
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(dangling ? t.dim : t.foreground).child(ref))
      .when(dangling, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.ansi3).child("dangling")))
      .child(div().flex_none().text_size(10.5).text_color(t.dim).child(img.Size ?? ""))
      .child(div().flex_none().text_size(10.5).text_color(t.dim).child(img.CreatedSince ?? ""));
  }

  volumeRow(t, v) {
    return h_flex().id(`dp-vol-${v.Name}`).h(28).flex_none().px(8).gap(7).items_center().rounded(7)
      .hover((s) => s.bg(t.hover)).tooltip(v.Mountpoint ?? v.Name)
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(v.Name))
      .child(div().flex_none().text_size(10.5).text_color(t.dim).child(v.Driver ?? ""));
  }

  networkRow(t, n) {
    return h_flex().id(`dp-net-${n.ID}`).h(28).flex_none().px(8).gap(7).items_center().rounded(7)
      .hover((s) => s.bg(t.hover)).tooltip(`${n.Name}\n${n.Driver} · ${n.Scope}`)
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(n.Name))
      .when(n.Internal === "true", (el) => el.child(div().flex_none().text_size(10.5).text_color(t.ansi3).child("internal")))
      .child(div().flex_none().text_size(10.5).text_color(t.dim).child(n.Driver ?? ""));
  }

  sectionBody(t, cx) {
    const d = this.data;
    switch (this.section) {
      case "images": {
        const list = (d?.images ?? []).filter((i) => matches(this.filter, i.Repository, i.Tag));
        if (!list.length) return this.emptyNote(t, d?.images.length ? "Nothing matches the filter." : "No images.");
        return v_flex().gap(1).children(list.map((i) => this.imageRow(t, i, cx)));
      }
      case "volumes": {
        const list = (d?.volumes ?? []).filter((v) => matches(this.filter, v.Name));
        if (!list.length) return this.emptyNote(t, "No volumes.");
        return v_flex().gap(1).children(list.map((v) => this.volumeRow(t, v)));
      }
      case "networks": {
        const list = (d?.networks ?? []).filter((n) => matches(this.filter, n.Name));
        if (!list.length) return this.emptyNote(t, "No networks.");
        return v_flex().gap(1).children(list.map((n) => this.networkRow(t, n)));
      }
      default:
        return this.containers(t, cx);
    }
  }

  emptyNote(t, text) {
    return empty(t, text);
  }

  // ---- frame ----------------------------------------------------------------

  header(t, cx) {
    const daemon = this.data || !this.error;
    return kitHead(t, {
      icon: "mods/docker-pro/icon.svg",
      title: "Docker",
      aside: this.data?.version ?? "",
      buttons: [
        h_flex().size(24).flex_none().items_center().justify_center()
          .tooltip(daemon ? "daemon connected" : "daemon not answering")
          .child(this.dot(t, daemon ? t.ansi2 : t.blocked).when(this.loading, (el) => el.loop("opacity", { from: 0.3, to: 1, period: 1200 }))),
        this.iconButton(t, "dp-refresh", svg("mods/github/icons/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.loading),
      ],
    });
  }

  usageLine(t) {
    const df = this.data?.df ?? [];
    if (!df.length) return div();
    const part = (type) => {
      const row = df.find((r) => r.Type?.toLowerCase().includes(type));
      return row ? `${row.Size}` : "0B";
    };
    const reclaim = df.reduce((n, r) => n + toBytes(r.Reclaimable), 0);
    const reclaimText = reclaim ? ` · ${fmtBytes(reclaim)} reclaimable` : "";
    return div().h(18).flex_none().px(8).text_size(10.5).text_color(t.dim).truncate()
      .tooltip(df.map((r) => `${r.Type}: ${r.Size} (${r.Reclaimable} reclaimable)`).join("\n"))
      .child(`Images ${part("image")} · Containers ${part("container")} · Volumes ${part("volume")}${reclaimText}`);
  }


  body(t, cx) {
    if (this.error && !this.data)
      return errorBox(t, "Docker isn't answering", this.error,
        [iconButton(t, "dp-retry", svg("mods/github/icons/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]);
    if (!this.data)
      return loading(t, "Talking to Docker…");
    return v_flex().flex_1().min_h(0).gap(0)
      .child(this.usageLine(t))
      .child(searchField(t, this.search))
      .child(this.pills(t, cx))
      .child(kitBody("dp-body").gap(1).pt(2).px(8)
        .when(Boolean(this.note), (el) => el.child(div().px(8).py(2).text_size(11).text_color(t.blocked).child(this.note)))
        .child(this.sectionBody(t, cx)));
  }

  footer(t) {
    const d = this.data;
    return foot(t,
      d ? `${d.containers.filter((c) => c.State === "running").length}/${d.containers.length} running · ${d.images.length} images` : "",
      this.copied ? "Copied" : "");
  }

  render(cx) {
    const t = theme();
    this.narrow = this.width / (settings().zoom || 1) < NARROW;
    return v_flex().id("docker-pro").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .child(this.header(t, cx))
      .child(this.body(t, cx))
      .child(this.footer(t));
  }
}

// Docker logs carry terminal colors and carriage returns; a panel line is plain.
const plain = (s) => s.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "");

// Byte helpers for Docker's human sizes ("563.3MB", "1.53GB").
function toBytes(s) {
  const m = /([\d.]+)\s*([kmgtp]?)i?b/i.exec(s ?? "");
  if (!m) return 0;
  const mult = { "": 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3, t: 1024 ** 4, p: 1024 ** 5 }[m[2].toLowerCase()];
  return parseFloat(m[1]) * mult;
}

function fmtBytes(n) {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)}GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(0)}MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)}KB`;
  return `${Math.round(n)}B`;
}

