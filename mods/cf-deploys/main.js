// Cloudflare deploys: the last deployment of every Worker and Pages project,
// newest first, so you see what changed recently without opening the
// dashboard. Read-only, and it shares the token with the Cloudflare panel
// (~/.config/herdr-app/cloudflare.json).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { appHome, readTextFile, theme, checking, window, run, closeOverlay, props, exec, settings, panes, focused } from "herdr";
import { closeOwnPane, head, iconButton, empty, loading, errorBox, body, foot, searchField, matches, dot, tag, NARROW, panelShown, size } from "./ui.js";

const CONFIG_PATH = `${appHome()}/cloudflare.json`;
const API = "https://api.cloudflare.com/client/v4";
const POLL = 5 * 60 * 1000;

async function readConfig() {
  const text = await readTextFile(CONFIG_PATH).catch(() => null);
  if (!text) return null;
  try {
    const cfg = JSON.parse(text);
    return cfg && typeof cfg === "object" ? cfg : null;
  } catch {
    return null;
  }
}

async function get(path, token) {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  let body = null;
  try {
    body = await res.json();
  } catch {}
  if (!res.ok || !body?.success) throw new Error(body?.errors?.[0]?.message ?? `HTTP ${res.status}`);
  return body.result;
}

const ago = (isoDate) => {
  if (!isoDate) return "never";
  const s = (Date.now() - new Date(isoDate).getTime()) / 1000;
  if (!Number.isFinite(s)) return "never";
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`;
  return `${Math.floor(s / 86400 / 30)}mo`;
};

export default class CloudflareDeploys extends View {
  init(_props, cx) {
    this.cfg = null;
    this.deploys = null;
    this.accountId = null;
    this.error = null;
    this.loading = false;
    this.updatedAt = null;
    this.copied = null;
    this.width = 368;
    this.filter = "";
    this.search = InputState.new({ placeholder: "Filter projects…" });
    this.search.on("change", (_e, cx) => {
      this.filter = this.search.value();
      cx.notify();
    });
    if (checking()) return;
    this.load(cx);
    cx.timer.every(POLL, (cx) => {
      if (window()?.visible && this.deploys && (props()?.overlay || panelShown("cf-deploys"))) this.load(cx);
    });
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const cfg = await readConfig();
        this.cfg = cfg;
        if (!cfg?.api_token) { this.deploys = null; return; }
        let accountId = cfg.account_id;
        if (!accountId) {
          const accounts = await get("/accounts", cfg.api_token);
          accountId = accounts?.[0]?.id;
          if (!accountId) throw new Error("This token can't see any account");
        }
        this.accountId = accountId;
        const [workers, pages] = await Promise.all([
          get(`/accounts/${accountId}/workers/scripts`, cfg.api_token),
          get(`/accounts/${accountId}/pages/projects`, cfg.api_token),
        ]);
        this.deploys = [
          ...(workers ?? []).map((w) => ({ kind: "worker", name: w.id, at: w.modified_on, note: "" })),
          ...(pages ?? []).map((p) => ({
            kind: "pages",
            name: p.name,
            at: p.latest_deployment?.created_on ?? null,
            note: p.latest_deployment?.deployment_trigger?.metadata?.branch ?? p.latest_deployment?.environment ?? "",
          })),
        ].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
        this.updatedAt = Date.now();
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  openDashboard(d) {
    if (!this.accountId) return;
    const url = d.kind === "worker"
      ? `https://dash.cloudflare.com/${this.accountId}/workers/services/view/${encodeURIComponent(d.name)}`
      : `https://dash.cloudflare.com/${this.accountId}/pages/view/${encodeURIComponent(d.name)}`;
    const platform = window()?.platform;
    const [command, args] =
      platform === "macos" ? ["open", [url]]
        : platform === "windows" ? ["cmd", ["/c", "start", "", url]]
          : ["xdg-open", [url]];
    exec(command, args).catch(() => null);
  }

  hide() {
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    else closeOwnPane("cf-deploys");
  }

  // Right-click a deploy to copy its name; the footer says so for a moment.
  copy(text, cx) {
    cx.write_to_clipboard(text);
    this.copied = "Copied";
    cx.timer.after(1200, (cx) => {
      if (!this.copied) return;
      this.copied = null;
      cx.notify();
    });
    cx.notify();
  }

  row(t, d) {
    const worker = d.kind === "worker";
    return h_flex().id(`cfd-${d.kind}-${d.name}`).h(28).flex_none().px(8).gap(7).items_center().rounded(7)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(`${worker ? "Worker" : "Pages"} · ${d.name}${d.note ? ` · ${d.note}` : ""}\nRight-click to copy the name`)
      .on_click(() => this.openDashboard(d))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.copy(d.name, cx);
      })
      .child(dot(t, worker ? t.ansi3 : t.ansi6))
      .child(div().flex_1().min_w(0).truncate().text_size(size.row).child(d.name))
      .when(!this.narrow, (el) => el.child(tag(t, d.note || (worker ? "worker" : "pages"))))
      .child(div().flex_none().text_size(size.meta).text_color(t.dim).child(ago(d.at)));
  }

  render(cx) {
    const t = theme();
    this.narrow = this.width / (settings().zoom || 1) < NARROW;
    const list = body("cfd-body").gap(1);
    if (!this.cfg?.api_token && !this.loading) {
      list
        .child(empty(t, "Connect Cloudflare first: the Cloudflare pane sets up the token."))
        .child(h_flex().id("cfd-open-cf").h(24).mx(8).px(8).flex_none().items_center().rounded(6).bg(t.hover)
          .text_size(size.second).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.selected).text_color(t.foreground))
          .on_click(() => {
            const tab = focused()?.tab;
            const open = panes().find((p) => p.tab === tab && p.mod === "cloudflare");
            if (open) run("pane.focus", { pane: open.pane });
            else run("pane.split", { direction: "right", mod: "cloudflare" });
          })
          .child("Open Cloudflare"));
    } else if (this.error && !this.deploys) {
      list.child(errorBox(t, "Cloudflare didn't answer", this.error,
        [iconButton(t, "cfd-retry", svg("mods/github/icons/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]));
    } else if (!this.deploys) {
      list.child(loading(t, "Reading deployments…"));
    } else {
      const shown = this.deploys.filter((d) => matches(this.filter, d.name, d.kind, d.note));
      list
        .when(this.deploys.length === 0, (el) => el.child(empty(t, "No Workers or Pages projects.")))
        .when(this.deploys.length > 0 && shown.length === 0, (el) => el.child(empty(t, "Nothing matches the filter.")))
        .children(shown.map((d) => this.row(t, d)));
    }
    return v_flex().id("cf-deploys").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .child(head(t, {
        icon: "mods/cf-deploys/icon.svg",
        title: "Deploys",
        aside: this.deploys ? String(this.deploys.length) : "",
        buttons: [
          iconButton(t, "cfd-refresh", svg("mods/github/icons/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.loading),
        ],
      }))
      .when(Boolean(this.deploys), (el) => el.child(searchField(t, this.search)))
      .child(list)
      .child(foot(t, this.deploys ? `${this.deploys.length} projects` : "", this.copied));
  }
}
