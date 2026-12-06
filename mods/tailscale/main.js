// Tailscale: this machine, its exit node, and every peer with its address,
// OS, relay and last seen. Click a value to copy it; ping an online peer from
// here.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { exec, theme, checking, window, run, closeOverlay, props, settings } from "herdr";
import { head, iconButton, loading, errorBox, body, dot, tag, section, foot, searchField, matches, NARROW, panelShown, size } from "./ui.js";

const POLL = 10000;

const ago = (iso) => {
  if (!iso || iso.startsWith("0001")) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!Number.isFinite(s) || s < 0) return "";
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
};

const ip4 = (ips) => (ips ?? []).find((ip) => !ip.includes(":")) ?? (ips ?? [])[0] ?? "";

export default class Tailscale extends View {
  init(_props, cx) {
    this.data = null;
    this.error = null;
    this.loading = false;
    this.pings = {}; // peer name -> "pinging…" | "pong …" | "no answer"
    this.copied = null;
    this.width = 368;
    this.filter = "";
    this.search = InputState.new({ placeholder: "Filter peers…" });
    this.search.on("change", (_e, cx) => {
      this.filter = this.search.value();
      cx.notify();
    });
    if (checking()) return;
    this.load(cx);
    cx.timer.every(POLL, (cx) => {
      if (window()?.visible && (props()?.overlay || panelShown("tailscale"))) this.load(cx);
    });
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("tailscale", ["status", "--json"], { timeout: 20000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || "tailscale didn't answer").trim().split("\n")[0]);
        if (r.stdout === this.lastRaw && this.data) return; // nothing changed: no redraw
        this.lastRaw = r.stdout;
        const j = JSON.parse(r.stdout);
        this.data = {
          backend: j.BackendState ?? "Unknown",
          version: j.Version ?? "",
          dns: j.MagicDNSSuffix ?? "",
          self: j.Self ?? null,
          exit: j.ExitNodeStatus ?? null,
          peers: Object.values(j.Peer ?? {})
            .map((p) => ({ ...p, ip: ip4(p.TailscaleIPs) }))
            .sort((a, b) => Number(Boolean(b.Online)) - Number(Boolean(a.Online))
              || String(b.LastSeen ?? "").localeCompare(String(a.LastSeen ?? ""))),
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

  ping(peer, cx) {
    if (this.pings[peer.HostName] === "pinging…") return;
    this.pings[peer.HostName] = "pinging…";
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", `timeout 6 tailscale ping -c 1 ${peer.ip}`]).catch((e) => ({ code: 1, stdout: "", stderr: String(e) }));
      const out = (r.stdout || r.stderr || "").trim().split("\n").filter(Boolean).pop() ?? "";
      this.pings[peer.HostName] = r.code === 0
        ? out.replace(/^pong from [^(]*\(?[^)]*\)?\s*/i, "pong ").trim() || "pong"
        : "no answer";
      cx.notify();
    });
  }

  copy(text, key, cx) {
    if (!text) return;
    cx.write_to_clipboard(text);
    this.copied = key;
    cx.timer.after(1200, (cx) => {
      if (this.copied !== key) return;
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

  copyRow(t, key, label, value, cx) {
    return h_flex().id(`ts-copy-${key}`).h(20).items_center().gap(8).rounded(4).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip("Click to copy")
      .on_click((_e, cx) => this.copy(value, key, cx))
      .child(div().flex_1().min_w(0).truncate().text_size(size.second).text_color(t.muted).child(label))
      .child(div().flex_none().max_w(170).truncate().text_size(size.second).text_color(t.foreground)
        .child(this.copied === key ? "copied" : value));
  }

  metric(t, label, value, color) {
    return h_flex().h(20).items_center().gap(8)
      .child(div().flex_1().min_w(0).truncate().text_size(size.second).text_color(t.muted).child(label))
      .child(div().flex_none().max_w(170).truncate().text_size(size.second).text_color(color ?? t.foreground).child(value));
  }

  self(t, cx) {
    const s = this.data.self;
    if (!s) return v_flex();
    return v_flex().gap(0).px(8)
      .child(h_flex().h(24).gap(6).items_center()
        .child(dot(t, s.Online ? t.ansi2 : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_size(size.row).font_medium().child(s.HostName ?? "this machine"))
        .child(tag(t, s.OS ?? "")))
      .child(this.copyRow(t, "dns", "DNS name", (s.DNSName ?? "").replace(/\.$/, ""), cx))
      .child(this.copyRow(t, "self-ip", "Address", ip4(s.TailscaleIPs), cx))
      .child(this.metric(t, "Relay", s.Relay ?? "–"))
      .when(Boolean(this.data.exit), (el) => el.child(this.metric(t, "Exit node", ip4(this.data.exit.TailscaleIPs) || "on", t.accent)));
  }

  peer(t, p, cx) {
    const ping = this.pings[p.HostName];
    return v_flex().id(`ts-peer-${p.HostName}`).py(2).px(8).rounded(7).hover((s) => s.bg(t.hover))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.copy(p.ip, `peer-${p.HostName}`, cx);
      })
      .child(h_flex().h(20).gap(7).items_center()
        .child(dot(t, p.Online ? t.ansi2 : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_size(size.row).text_color(p.Online ? t.foreground : t.muted).child(p.HostName ?? "?"))
        .when(!this.narrow && Boolean(p.OS), (el) => el.child(tag(t, p.OS)))
        .when(p.ExitNodeOption, (el) => el.child(tag(t, "exit", t.ansi3)))
        .child(div().flex_none().text_size(size.meta).text_color(t.dim).child(p.Online ? "online" : ago(p.LastSeen))))
      .child(h_flex().h(16).pl(13).gap(7).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(size.micro).text_color(t.dim).tooltip(p.ip).child(p.ip))
        .when(!this.narrow && Boolean(p.Relay), (el) => el.child(tag(t, p.Relay)))
        .child(h_flex().id(`ts-ping-${p.HostName}`).h(16).px(4).flex_none().items_center().rounded(3).text_size(size.micro)
          .bg(t.hover).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.selected).text_color(t.foreground))
          .on_click((_e, cx) => this.ping(p, cx)).child("ping"))
        .child(h_flex().id(`ts-copy-${p.HostName}`).h(16).px(4).flex_none().items_center().rounded(3).text_size(size.micro)
          .bg(t.hover).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.selected).text_color(t.foreground))
          .on_click((_e, cx) => this.copy(p.ip, `peer-${p.HostName}`, cx))
          .child(this.copied === `peer-${p.HostName}` ? "copied" : "copy")))
      .when(Boolean(ping), (el) => el.child(div().pl(13).text_size(size.micro).text_color(ping === "no answer" ? t.blocked : t.dim).truncate()
        .when(ping === "pinging…", (sub) => sub.loop("opacity", { from: 0.4, to: 1, period: 700 })).child(ping)));
  }

  render(cx) {
    const t = theme();
    this.narrow = this.width / (settings().zoom || 1) < NARROW;
    const online = (this.data?.peers ?? []).filter((p) => p.Online).length;
    const list = body("ts-body").gap(10);
    if (this.error && !this.data) {
      list.child(errorBox(t, "Tailscale didn't answer", this.error,
        [iconButton(t, "ts-retry", svg("mods/workspace-chrome/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]));
    } else if (!this.data) {
      list.child(loading(t, "Reading Tailscale…"));
    } else {
      const d = this.data;
      const peers = d.peers.filter((p) => matches(this.filter, p.HostName, p.ip, p.OS));
      list
        .when(d.backend !== "Running", (el) => el.child(div().px(8).py(2).text_size(size.second).text_color(t.blocked).child(`Tailscale is ${d.backend}.`)))
        .child(section(t, "This machine"))
        .child(this.self(t, cx))
        .child(section(t, "Peers", `${online}/${d.peers.length} online`))
        .when(peers.length === 0 && d.peers.length > 0, (el) => el.child(div().px(8).py(2).text_size(size.second).text_color(t.dim).child("Nothing matches the filter.")))
        .children(peers.map((p) => this.peer(t, p, cx)));
    }
    return v_flex().id("tailscale").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .child(head(t, {
        icon: "mods/tailscale/icon.svg",
        title: "Tailscale",
        aside: this.data?.version ?? "",
        buttons: [
          iconButton(t, "ts-refresh", svg("mods/workspace-chrome/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.loading),
        ],
      }))
      .when(Boolean(this.data), (el) => el.child(searchField(t, this.search)))
      .child(list)
      .child(foot(t, this.data ? `${online}/${this.data.peers.length} peers online` : "", this.copied ? "Copied" : ""));
  }
}
