import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, theme, run, checking, panes, spaces } from "herdr";

const PANEL = "panel";

// As a pane this copy polls only while a docker pane is in the shown tab
// (and not zoomed over). A pane copy is not told its pane id, so identify
// by mod + shown tab; with no docker pane anywhere, shown.
function shown() {
  const tab = spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id;
  const pane = tab ? panes().find((p) => p.tab === tab && p.mod === "docker") : null;
  if (!pane) return !panes().some((p) => p.mod === "docker");
  return !panes().some((p) => p.tab === pane.tab && p.zoomed && p.pane !== pane.pane);
}

export default class Docker extends View {
  init(_props, cx) {
    this.tab = "containers";
    this.containers = [];
    this.images = [];
    this.volumes = [];
    this.networks = [];
    this.systemDf = null;
    this.selected = null;
    this.detail = null;
    this.logs = [];
    this.logsWrap = true;
    this.logsTail = 200;
    this.busy = null;
    this.error = null;
    this.filter = "all";
    this.search = "";
    this.dockerAvailable = null;
    this.dockerError = null;
    this._rawError = null;

    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(5000, (cx) => { if (this.dockerAvailable && shown()) this.refresh(cx); });
    cx.timer.every(3000, (cx) => { if (this.selected && this.tab === "containers" && shown()) this.refreshLogs(cx); });
  }

  shortError(e) {
    // One line, capped: herdr's exec errors can embed the whole command output.
    const line = String(e?.message || e).split("\n")[0].trim();
    return line.length > 180 ? `${line.slice(0, 180)}…` : line;
  }

  async runDocker(args) {
    try {
      // Via sh -c like docker-pro: direct exec("docker", …) fails in the app sandbox.
      const quote = (a) => `'${String(a).replace(/'/g, `'\\''`)}'`;
      const r = await exec("sh", ["-c", ["docker", ...args].map(quote).join(" ")], { timeout: 30000 });
      if (r.code !== 0) throw new Error(r.stderr || r.stdout || "docker command failed");
      this.dockerAvailable = true;
      return r.stdout;
    } catch (e) {
      const msg = String(e?.message || e).toLowerCase();
      this.dockerAvailable = false;
      if (msg.includes("command not found") || msg.includes("not found")) {
        this.dockerError = "Docker not found. Install Docker to use this panel.";
      } else if (msg.includes("permission denied") || msg.includes("permission") || msg.includes("access denied")) {
        this.dockerError = "Permission denied. Run: sudo usermod -aG docker $USER  (then log out and back in)";
      } else if (msg.includes("cannot connect") || msg.includes("daemon running") || msg.includes("connection refused") || msg.includes("no such file")) {
        this.dockerError = "Docker daemon not running. Start it with: sudo systemctl start docker";
      } else {
        this.dockerError = "Docker command failed.";
      }
      this._rawError = this.shortError(e);
      throw e;
    }
  }

  parseLines(text) {
    return (text || "").trim().split("\n").filter(Boolean).map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean);
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      this.dockerError = null;
      this.dockerAvailable = true;
      try {
        if (this.tab === "containers") {
          // Slim fields only: {{json .}} embeds the full Labels map (compose dumps its whole config there).
          const out = await this.runDocker(["ps", "-a", "--format", '{{printf "{\\"ID\\":%q,\\"Names\\":%q,\\"Image\\":%q,\\"State\\":%q,\\"Status\\":%q,\\"CreatedAt\\":%q}" .ID .Names .Image .State .Status .CreatedAt}}']);
          this.containers = this.parseLines(out);
          // fetch stats for running containers
          try {
            const sout = await this.runDocker(["stats", "--no-stream", "--format", "{{json .}}"]);
            const stats = this.parseLines(sout);
            const map = new Map(stats.map((s) => [s.Name || s.ID, s]));
            this.containers = this.containers.map((c) => ({ ...c, _stats: map.get(c.Names || c.ID) }));
          } catch {}
        } else if (this.tab === "images") {
          const out = await this.runDocker(["images", "--format", "{{json .}}"]);
          this.images = this.parseLines(out);
        } else if (this.tab === "volumes") {
          const out = await this.runDocker(["volume", "ls", "--format", "{{json .}}"]);
          this.volumes = this.parseLines(out);
        } else if (this.tab === "networks") {
          const out = await this.runDocker(["network", "ls", "--format", "{{json .}}"]);
          this.networks = this.parseLines(out);
        } else if (this.tab === "system") {
          const out = await this.runDocker(["system", "df", "--format", "{{json .}}"]);
          this.systemDf = this.parseLines(out);
        }
      } catch (e) {
        // error already set in runDocker
      }
      cx.notify();
    });
  }

  refreshLogs(cx) {
    if (!this.selected) return;
    cx.spawn(async (cx) => {
      try {
        const out = await this.runDocker(["logs", "--tail", String(this.logsTail), this.selected]);
        this.logs = (out || "").split("\n");
      } catch {
        this.logs = [this.dockerError || "Failed to fetch logs"];
      }
      cx.notify();
    });
  }

  async inspectData(name) {
    try {
      const out = await this.runDocker(["inspect", name]);
      const arr = JSON.parse(out);
      this.detail = arr && arr[0] ? arr[0] : null;
    } catch {
      this.detail = null;
    }
  }

  doAction(cx, action, name, args) {
    this.busy = action;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.runDocker(args);
        this.error = null;
      } catch (e) {
        this.error = this.shortError(e);
      }
      this.busy = null;
      await this.refresh(cx);
      cx.notify();
    });
  }

  setTab(tab, cx) {
    this.tab = tab;
    this.selected = null;
    this.detail = null;
    this.logs = [];
    this.refresh(cx);
    cx.notify();
  }

  selectContainer(name, cx) {
    if (this.selected === name) {
      this.selected = null;
      this.detail = null;
      this.logs = [];
    } else {
      this.selected = name;
      this.detail = null;
      this.logs = [];
      cx.spawn(async (cx) => {
        await this.inspectData(name);
        this.refreshLogs(cx);
        cx.notify();
      });
    }
    cx.notify();
  }

  t() { return theme(); }

  render(cx) {
    const t = this.t();
    if (this.dockerAvailable === null) {
      return v_flex().size_full().items_center().justify_center().gap(8).p(16)
        .child(div().text_size(12.5).text_color(t.foreground).child("Docker"))
        .child(div().text_size(11.5).text_color(t.dim).child("Checking Docker..."));
    }
    if (!this.dockerAvailable) {
      return v_flex().size_full().items_center().justify_center().gap(8).p(16)
        .child(div().text_size(12.5).text_color(t.foreground).child("Docker"))
        .child(div().text_size(11.5).text_color(t.blocked).text_center().child(this.dockerError || "Docker not available"))
        .child(div().text_size(10.5).text_color(t.dim).text_center().child("Error: " + (this._rawError || "")))
        .child(div().text_size(11).text_color(t.dim).text_center().child("Run: sudo usermod -aG docker $USER  (then restart)"))
        .child(div().id("docker-retry").px(12).py(6).rounded(6).bg(t.raised).text_size(11.5).text_color(t.foreground).cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, c) => { this.dockerAvailable = true; this.dockerError = null; this.refresh(c); c.notify(); }).child("Retry"));
    }

    return v_flex().size_full().min_h(0).text_size(12.5)
      .child(this.header(t, cx))
      .when(this.error, (el) => el.child(div().px(12).py(6).text_size(11).text_color(t.blocked).child(this.error)))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().mode("hover")
        .children(this.body(t, cx)));
  }

  header(t, cx) {
    const tabs = ["containers", "images", "volumes", "networks", "system"];
    const labels = { containers: "Containers", images: "Images", volumes: "Volumes", networks: "Networks", system: "System" };
    return h_flex().flex_none().h(36).px(8).gap(2).items_center()
      .children(tabs.map((tb) => div().id(`docker-tab-${tb}`).h(20).px(6).flex().items_center().rounded(4).text_size(10.5).font_medium()
        .cursor_pointer().text_color(this.tab === tb ? t.foreground : t.muted)
        .bg(this.tab === tb ? t.selected : "#00000000")
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, c) => this.setTab(tb, c))
        .child(labels[tb])))
      .child(div().flex_1())
      .child(div().id("docker-refresh").size(24).flex().items_center().justify_center().rounded(6).cursor_pointer().text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, c) => this.refresh(c))
        .child(svg("mods/github/icons/refresh.svg").size(13)));
  }

  body(t, cx) {
    if (this.tab === "containers") return this.containersView(t, cx);
    if (this.tab === "images") return this.imagesView(t, cx);
    if (this.tab === "volumes") return this.volumesView(t, cx);
    if (this.tab === "networks") return this.networksView(t, cx);
    if (this.tab === "system") return this.systemView(t, cx);
    return [];
  }

  // ---- Containers ----
  containersView(t, cx) {
    const filters = ["all", "running", "stopped"];
    const filtered = this.containers.filter((c) => {
      if (this.filter === "running") return (c.State || "").toLowerCase().includes("running");
      if (this.filter === "stopped") return !(c.State || "").toLowerCase().includes("running");
      return true;
    }).filter((c) => {
      if (!this.search) return true;
      const q = this.search.toLowerCase();
      return (c.Names || "").toLowerCase().includes(q) || (c.Image || "").toLowerCase().includes(q);
    });

    const rows = [];
    // filter pills
    rows.push(h_flex().flex_none().px(8).py(6).gap(4)
      .children(filters.map((f) => div().id(`docker-filter-${f}`).h(20).px(6).flex().items_center().rounded(4).text_size(10.5).font_medium().cursor_pointer()
        .text_color(this.filter === f ? t.foreground : t.muted)
        .bg(this.filter === f ? t.selected : "#00000000")
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, c) => { this.filter = f; c.notify(); })
        .child(f.charAt(0).toUpperCase() + f.slice(1)))));

    // container rows
    for (const c of filtered) {
      const name = c.Names || c.ID || "?";
      const running = (c.State || "").toLowerCase().includes("running");
      const statusColor = running ? t.ansi2 : (c.State || "").toLowerCase().includes("exited") ? t.blocked : t.dim;
      rows.push(v_flex().flex_none()
        .child(h_flex().id(`docker-ctr-${name}`).h(36).px(8).gap(8).items_center().cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.selectContainer(name, cx))
          .child(div().size(8).rounded(4).flex_none().bg(statusColor))
          .child(div().flex_1().min_w(0).truncate().font_medium().text_color(t.foreground).tooltip(name).child(name))
          .when(!(running && c._stats), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).truncate().max_w(80).tooltip(c.Image || "").child(c.Image || "")))
          .when(running && c._stats, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.muted).child(`${c._stats.CPUPerc || ""} · ${(c._stats.MemUsage || "").split("/")[0].trim()}`.trim())))
                     .child(h_flex().flex_none().gap(2)
            .when(!running, (el) => el.child(this.actBtn("start", svg("mods/docker/icons/play.svg").size(12), "Start", t.ansi2, t, (cx) => this.doAction(cx, "Start", name, ["start", name]))))
            .when(running, (el) => el.child(this.actBtn("stop", svg("mods/docker/icons/stop.svg").size(12), "Stop", t.blocked, t, (cx) => this.doAction(cx, "Stop", name, ["stop", name]))))
            .child(this.actBtn("restart", svg("mods/github/icons/refresh.svg").size(12), "Restart", t.muted, t, (cx) => this.doAction(cx, "Restart", name, ["restart", name]))))
           )
.when(this.selected === name, (el) => el.child(this.containerDetail(t, cx, c))));
    }

    if (filtered.length === 0) {
      rows.push(div().px(8).py(4).text_size(11.5).text_color(t.dim).child(this.containers.length === 0 ? "No containers found." : "No containers match filter."));
    }

    return rows;
  }

  containerDetail(t, cx, c) {
    const name = c.Names || c.ID;
    const tabs = ["logs", "env", "config", "mounts", "network"];
    const labels = { logs: "Logs", env: "Env", config: "Config", mounts: "Mounts", network: "Network" };
    if (!this.detailTab) this.detailTab = "logs";

    const detailRows = [];
    // sub-tabs
    detailRows.push(h_flex().flex_none().px(8).py(4).gap(2)
      .children(tabs.map((tb) => div().id(`docker-detail-${tb}`).px(6).py(2).rounded(4).text_size(10.5).font_semibold().cursor_pointer()
        .text_color(this.detailTab === tb ? t.foreground : t.muted)
        .bg(this.detailTab === tb ? t.selected : "#00000000")
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cc) => { this.detailTab = tb; cc.notify(); })
        .child(labels[tb]))));

    if (this.detailTab === "logs") {
      detailRows.push(h_flex().flex_none().px(8).py(2).gap(4).items_center()
        .child(div().text_size(10.5).text_color(t.muted).child("Tail:"))
        .children([100, 200, 500].map((n) => div().id(`docker-tail-${n}`).px(4).py(1).rounded(3).text_size(10).cursor_pointer()
          .text_color(this.logsTail === n ? t.foreground : t.muted)
          .bg(this.logsTail === n ? t.selected : "#00000000")
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cc) => { this.logsTail = n; this.refreshLogs(cc); cc.notify(); })
          .child(String(n))))
        .child(div().flex_1())
        .child(div().id("docker-wrap").px(6).py(2).rounded(4).text_size(10.5).cursor_pointer()
          .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cc) => { this.logsWrap = !this.logsWrap; cc.notify(); })
          .child(this.logsWrap ? "Wrap: on" : "Wrap: off"))
        .child(div().id("docker-logs-clear").px(6).py(2).rounded(4).text_size(10.5).cursor_pointer().text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cc) => { this.logs = []; cc.notify(); }).child("Clear")));
      const logStyle = this.logsWrap ? "pre-wrap" : "pre";
      detailRows.push(v_flex().flex_none().px(8).py(4).gap(1).bg(t.canvas).rounded(6).max_h(300).overflow_y_scrollbar().mode("hover")
        .children((this.logs.length ? this.logs : ["(no logs)"]).map((line, i) =>
          div().id(`log-${i}`).text_size(10.5).text_color(t.foreground).font_family("monospace")
            .when(this.logsWrap, (el) => el.whitespace_normal())
            .when(!this.logsWrap, (el) => el.whitespace_nowrap())
            .child(line || " "))));
    } else if (this.detailTab === "env") {
      const envs = this.detail?.Config?.Env || [];
      if (envs.length === 0) {
        detailRows.push(div().px(8).py(6).text_size(11).text_color(t.dim).child("No environment variables."));
      } else {
        for (const env of envs) {
          const idx = env.indexOf("=");
          const key = idx >= 0 ? env.slice(0, idx) : env;
          const val = idx >= 0 ? env.slice(idx + 1) : "";
          detailRows.push(h_flex().flex_none().px(8).py(2).gap(6).items_start()
            .child(div().flex_none().text_size(10.5).font_semibold().text_color(t.accent).child(key))
            .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.foreground).child(val)));
        }
      }
    } else if (this.detailTab === "config") {
      const cfg = this.detail?.Config || {};
      const host = this.detail?.HostConfig || {};
      const entries = [
        ["Image", cfg.Image],
        ["Command", Array.isArray(cfg.Cmd) ? cfg.Cmd.join(" ") : cfg.Cmd],
        ["Entrypoint", Array.isArray(cfg.Entrypoint) ? cfg.Entrypoint.join(" ") : cfg.Entrypoint],
        ["Working Dir", cfg.WorkingDir],
        ["User", cfg.User],
        ["Restart Policy", host.RestartPolicy?.Name],
        ["Privileged", host.Privileged],
        ["Network Mode", host.NetworkMode],
        ["PID Mode", host.PidMode],
        ["IPC Mode", host.IpcMode],
      ];
      for (const [k, v] of entries) {
        if (v === undefined || v === null || v === "") continue;
        detailRows.push(h_flex().flex_none().px(8).py(2).gap(6)
          .child(div().flex_none().w(100).text_size(10.5).text_color(t.muted).child(k))
          .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.foreground).child(String(v))));
      }
      // labels
      const labels = this.detail?.Config?.Labels || {};
      if (Object.keys(labels).length) {
        detailRows.push(div().px(8).py(4).text_size(10.5).font_semibold().text_color(t.muted).child("Labels"));
        for (const [k, v] of Object.entries(labels)) {
          detailRows.push(h_flex().flex_none().px(8).py(1).gap(6)
            .child(div().flex_none().text_size(10).text_color(t.accent).child(k))
            .child(div().flex_1().min_w(0).text_size(10).text_color(t.foreground).child(v)));
        }
      }
    } else if (this.detailTab === "mounts") {
      const mounts = this.detail?.Mounts || [];
      if (mounts.length === 0) {
        detailRows.push(div().px(8).py(6).text_size(11).text_color(t.dim).child("No mounts."));
      } else {
        for (const m of mounts) {
          detailRows.push(v_flex().flex_none().px(8).py(4).gap(2).border_b(0)
            .child(h_flex().gap(6).items_center()
              .child(div().text_size(10.5).font_semibold().text_color(t.foreground).child(m.Destination || "?"))
              .child(div().text_size(10).text_color(t.muted).child(m.Mode || "")))
            .child(div().text_size(10).text_color(t.dim).child(m.Source || "(anonymous)"))
            .child(div().text_size(10).text_color(t.muted).child(m.Type || "")));
        }
      }
    } else if (this.detailTab === "network") {
      const net = this.detail?.NetworkSettings || {};
      detailRows.push(h_flex().flex_none().px(8).py(2).gap(6)
        .child(div().flex_none().w(80).text_size(10.5).text_color(t.muted).child("IP"))
        .child(div().flex_1().text_size(10.5).text_color(t.foreground).child(net.IPAddress || "-")));
      detailRows.push(h_flex().flex_none().px(8).py(2).gap(6)
        .child(div().flex_none().w(80).text_size(10.5).text_color(t.muted).child("Gateway"))
        .child(div().flex_1().text_size(10.5).text_color(t.foreground).child(net.Gateway || "-")));
      detailRows.push(h_flex().flex_none().px(8).py(2).gap(6)
        .child(div().flex_none().w(80).text_size(10.5).text_color(t.muted).child("Mac"))
        .child(div().flex_1().text_size(10.5).text_color(t.foreground).child(net.MacAddress || "-")));
      const ports = net.Ports || {};
      if (Object.keys(ports).length) {
        detailRows.push(div().px(8).py(4).text_size(10.5).font_semibold().text_color(t.muted).child("Ports"));
        for (const [k, v] of Object.entries(ports)) {
          const mapping = (v || []).map((p) => `${p.HostIp || "0.0.0.0"}:${p.HostPort}`).join(", ") || "not published";
          detailRows.push(h_flex().flex_none().px(8).py(1).gap(6)
            .child(div().flex_none().text_size(10).text_color(t.accent).child(k))
            .child(div().flex_1().text_size(10).text_color(t.foreground).child(mapping)));
        }
      }
      const nets = net.Networks || {};
      if (Object.keys(nets).length) {
        detailRows.push(div().px(8).py(4).text_size(10.5).font_semibold().text_color(t.muted).child("Networks"));
        for (const [k, v] of Object.entries(nets)) {
          detailRows.push(h_flex().flex_none().px(8).py(1).gap(6)
            .child(div().flex_none().text_size(10).text_color(t.accent).child(k))
            .child(div().flex_1().text_size(10).text_color(t.foreground).child(v.IPAddress || "")));
        }
      }
    }

    // action buttons
    const running = (c.State || "").toLowerCase().includes("running");
    const btns = h_flex().flex_none().px(8).py(4).gap(4).items_center()
      .when(!running, (el) => el.child(this.actBtn("start", svg("mods/docker/icons/play.svg").size(12), "Start", t.ansi2, t, (cx) => this.doAction(cx, "Start", name, ["start", name]))))
      .when(running, (el) => el.child(this.actBtn("stop", svg("mods/docker/icons/stop.svg").size(12), "Stop", t.blocked, t, (cx) => this.doAction(cx, "Stop", name, ["stop", name]))))
      .child(this.actBtn("restart", svg("mods/github/icons/refresh.svg").size(12), "Restart", t.muted, t, (cx) => this.doAction(cx, "Restart", name, ["restart", name])))
      .when(running, (el) => el.child(this.actBtn("pause", svg("mods/docker/icons/pause.svg").size(12), "Pause", t.muted, t, (cx) => this.doAction(cx, "Pause", name, ["pause", name]))))
      .child(this.actBtn("remove", svg("mods/workspace-chrome/x.svg").size(12), "Remove", t.blocked, t, (cx) => this.doAction(cx, "Remove", name, ["rm", "-f", name])));

    return v_flex().flex_none().px(4).py(4).gap(4).bg(t.surface).rounded(6).mx(4).mb(4)
      .child(btns)
      .child(v_flex().flex_none().gap(2).children(detailRows));
  }

  actBtn(id, icon, title, color, t, fn) {
    return div().id(id).size(24).flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(color).hover((s) => s.bg(t.raised).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); })
      .child(icon);
  }

  // ---- Images ----
  imagesView(t, cx) {
    const rows = [];
    rows.push(h_flex().flex_none().px(8).py(6).gap(4).items_center()
      .child(div().text_size(11).font_medium().text_color(t.dim).child(`${this.images.length} images`))
      .child(div().flex_1())
      .child(this.actBtn("img-pull", svg("mods/workspace-chrome/plus.svg").size(12), "Pull", t.ansi2, t, (cx) => {
        this.error = "Use terminal: docker pull <image>";
        cx.notify();
      })));
    for (const img of this.images) {
      const name = (img.Repository || "<none>") + ":" + (img.Tag || "<none>");
      rows.push(h_flex().id(`docker-img-${img.ID}`).h(32).px(8).gap(8).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
        .child(svg("mods/docker/icons/image.svg").size(13).text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).tooltip(name).child(name))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).child(img.Size || ""))
        .child(h_flex().flex_none().gap(2)
          .child(this.actBtn("img-rm", svg("mods/workspace-chrome/x.svg").size(11), "Remove", t.blocked, t, (cx) => this.doAction(cx, "Remove image", img.ID, ["rmi", img.ID])))));
    }
    if (this.images.length === 0) {
      rows.push(div().px(8).py(4).text_size(11.5).text_color(t.dim).child("No images found."));
    }
    return rows;
  }

  // ---- Volumes ----
  volumesView(t, cx) {
    const rows = [];
    rows.push(h_flex().flex_none().px(8).py(6).gap(4).items_center()
      .child(div().text_size(11).font_medium().text_color(t.dim).child(`${this.volumes.length} volumes`))
      .child(div().flex_1())
      .child(this.actBtn("vol-prune", svg("mods/docker/icons/prune.svg").size(12), "Prune unused", t.blocked, t, (cx) => this.doAction(cx, "Prune volumes", null, ["volume", "prune", "-f"]))));
    for (const v of this.volumes) {
      rows.push(h_flex().id(`docker-vol-${v.Name}`).h(32).px(8).gap(8).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
        .child(svg("mods/docker/icons/volume.svg").size(13).text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).tooltip(v.Name || "?").child(v.Name || "?"))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).truncate().max_w(100).child(v.Driver || ""))
        .child(this.actBtn("vol-rm", svg("mods/workspace-chrome/x.svg").size(11), "Remove", t.blocked, t, (cx) => this.doAction(cx, "Remove volume", v.Name, ["volume", "rm", v.Name]))));
    }
    if (this.volumes.length === 0) {
      rows.push(div().px(8).py(4).text_size(11.5).text_color(t.dim).child("No volumes found."));
    }
    return rows;
  }

  // ---- Networks ----
  networksView(t, cx) {
    const rows = [];
    rows.push(h_flex().flex_none().px(8).py(6).gap(4).items_center()
      .child(div().text_size(11).font_medium().text_color(t.dim).child(`${this.networks.length} networks`)));
    for (const n of this.networks) {
      rows.push(h_flex().id(`docker-net-${n.ID}`).h(32).px(8).gap(8).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
        .child(svg("mods/docker/icons/network.svg").size(13).text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).tooltip(n.Name || "?").child(n.Name || "?"))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).child(n.Driver || ""))
        .child(div().flex_none().text_size(10.5).text_color(t.muted).child(n.Scope || ""))
        .when(n.Name !== "bridge" && n.Name !== "host" && n.Name !== "none", (el) =>
          el.child(this.actBtn("net-rm", svg("mods/workspace-chrome/x.svg").size(11), "Remove", t.blocked, t, (cx) => this.doAction(cx, "Remove network", n.Name, ["network", "rm", n.Name])))));
    }
    if (this.networks.length === 0) {
      rows.push(div().px(8).py(4).text_size(11.5).text_color(t.dim).child("No networks found."));
    }
    return rows;
  }

  // ---- System ----
  systemView(t, cx) {
    const rows = [];
    rows.push(h_flex().flex_none().px(8).py(6).gap(4).items_center()
      .child(div().text_size(11).font_medium().text_color(t.dim).child("Docker System"))
      .child(div().flex_1())
      .child(this.actBtn("sys-prune", svg("mods/docker/icons/prune.svg").size(12), "Prune all", t.blocked, t, (cx) => this.doAction(cx, "Prune", null, ["system", "prune", "-f"]))));
    if (this.systemDf && this.systemDf.length) {
      for (const d of this.systemDf) {
        rows.push(h_flex().flex_none().px(8).py(4).gap(8).items_center()
          .child(div().flex_1().text_size(11).text_color(t.foreground).child(d.Type || "?"))
          .child(div().flex_none().text_size(11).text_color(t.muted).child(d.TotalCount || "0"))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(d.Size || "0B"))
          .child(div().flex_none().text_size(10.5).text_color(t.muted).child(d.Reclaimable || "")));
      }
    } else {
      rows.push(div().px(8).py(4).text_size(11.5).text_color(t.dim).child("Loading system info..."));
    }
    return rows;
  }
}
