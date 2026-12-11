// Cloudflare: account, zone traffic, Workers, Pages, R2, D1, KV and Vectorize
// in the side panel. Read-only: it never changes anything in the account.
// The API token lives in ~/.config/herdr-app/cloudflare.json.
//
// Look: the Omarchy sidebar's language (13/12.5/11.5/11 type, 28-30 px rows,
// rounded(7) hovers, dim headings, no card borders), and it reads its own
// width to drop columns when the panel is narrow.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, checking, window, exec, closeOverlay, props, run, settings } from "herdr";
import { closeOwnPane,
  head as kitHead, iconButton as kitIconButton, section, metric as kitMetric,
  chip, empty, loading, errorBox, body as kitBody, foot, NARROW, panelShown, size,
} from "./ui.js";
import { readConfig, writeConfig, loadAll, fmtNum, fmtBytes, ago } from "./api.js";

const RANGES = [
  ["24h", "24h"],
  ["7d", "7d"],
  ["30d", "30d"],
];
const TOKEN_URL = "https://dash.cloudflare.com/profile/api-tokens";
const NARROW = 330;

function openUrl(url) {
  const platform = window()?.platform;
  const [command, args] =
    platform === "macos"
      ? ["open", [url]]
      : platform === "windows"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  exec(command, args).catch(() => null);
}

const clock = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export default class Cloudflare extends View {
  init(_props, cx) {
    this.range = localStorage.getItem("cf.range") ?? "7d";
    this.cfg = null;
    this.data = null;
    this.error = null;
    this.loading = false;
    this.saving = false;
    this.saved = false;
    this.ready = false;
    this.updatedAt = null;
    this.copied = null;
    this.generation = 0;
    this.focused = null;
    this.width = 368;

    this.token = InputState.new({ placeholder: "Paste a read-only API token" });
    this.token.set_masked(true);
    this.account = InputState.new({ placeholder: "Optional: account ID" });
    this.token.on("focus", (_e, cx) => { this.focused = "token"; cx.notify(); });
    this.account.on("focus", (_e, cx) => { this.focused = "account"; cx.notify(); });
    this.token.on("blur", (_e, cx) => { if (this.focused === "token") this.focused = null; cx.notify(); });
    this.account.on("blur", (_e, cx) => { if (this.focused === "account") this.focused = null; cx.notify(); });
    this.token.on("submit", (_e, cx) => this.save(cx));
    this.handle = cx.focus_handle();

    if (checking()) return;
    this.load(cx);
    cx.timer.every(5 * 60 * 1000, (cx) => {
      if (!window()?.visible || !(props()?.overlay || panelShown("cloudflare"))) return;
      // Without a token, pick one up from disk on the next tick.
      if (this.data || (!this.loading && !this.cfg?.api_token)) this.load(cx);
    });
  }

  load(cx) {
    const generation = ++this.generation;
    this.loading = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const cfg = await readConfig();
        if (generation !== this.generation) return;
        this.cfg = cfg;
        if (!cfg?.api_token) { this.data = null; return; }
        const data = await loadAll(cfg, this.range);
        if (generation !== this.generation) return;
        this.data = data;
        this.updatedAt = Date.now();
        this.saved = false;
      } catch (e) {
        if (generation === this.generation) this.error = String(e?.message ?? e);
      } finally {
        if (generation === this.generation) {
          this.loading = false;
          this.ready = true;
          cx.notify();
        }
      }
    });
  }

  setRange(range, cx) {
    if (this.range === range) return;
    this.range = range;
    localStorage.setItem("cf.range", range);
    this.load(cx);
  }

  save(cx) {
    const token = this.token.value().trim();
    if (!token || this.saving) return;
    this.saving = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const cfg = { ...((await readConfig()) ?? {}) };
        cfg.api_token = token;
        const account = this.account.value().trim();
        if (account) cfg.account_id = account;
        else delete cfg.account_id;
        await writeConfig(cfg);
        this.token.set_value("");
        this.account.set_value("");
        this.saved = true;
        this.cfg = cfg;
        this.loading = false;
        this.load(cx);
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.saving = false;
        cx.notify();
      }
    });
  }

  useAnotherToken(cx) {
    this.cfg = { ...(this.cfg ?? {}), api_token: "" };
    this.data = null;
    this.error = null;
    cx.notify();
  }

  hide() {
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    else closeOwnPane("cloudflare");
  }

  // ---- pieces ---------------------------------------------------------------

  iconButton(t, id, glyph, label, action, busy = false) {
    return kitIconButton(t, id, glyph, label, action, busy);
  }

  flatButton(t, id, label, action, primary = false) {
    return chip(t, id, label, action, primary);
  }

  heading(t, title, aside) {
    return section(t, title, aside);
  }

  metric(t, label, value, color) {
    return kitMetric(t, label, value, color);
  }

  row(t, id, on_click, on_right) {
    return h_flex().id(id).h(28).flex_none().px(8).gap(8).items_center().rounded(7)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_click(on_click)
      .when(Boolean(on_right), (el) => el.tooltip("Right-click to copy the name")
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          on_right(cx);
        }));
  }

  // Right-click a row to copy its name; the footer says so for a moment.
  copy(text, cx) {
    cx.write_to_clipboard(text);
    this.copied = true;
    cx.timer.after(1200, (cx) => {
      if (!this.copied) return;
      this.copied = null;
      cx.notify();
    });
    cx.notify();
  }

  emptyNote(t, text) {
    return empty(t, text);
  }

  unavailable(t, section) {
    const e = this.data?.errors?.find((x) => x.section === section);
    if (!e) return [];
    return [div().px(8).pb(2).text_size(11).text_color(t.blocked).truncate().tooltip(e.message)
      .child(`unavailable: ${e.message}`)];
  }

  chart(t, points, narrow) {
    const max = Math.max(1, ...points.map((p) => p.requests));
    return h_flex().id("cf-chart").h(narrow ? 48 : 60).items_end().gap(1)
      .children(points.length
        ? points.map((p, i) => div().id(`cf-bar-${i}`).flex_1().min_w(1).rounded_t(2)
            .h(Math.max(2, Math.round((p.requests / max) * (narrow ? 46 : 58))))
            .bg(p.requests ? t.accent : t.border)
            .transition("height", { duration: 240, easing: "ease-out" })
            .tooltip(`${p.label}: ${fmtNum(p.requests)} requests · ${fmtBytes(p.bytes)}`))
        : [div().text_size(11.5).text_color(t.dim).child("No traffic in this range")]);
  }

  rangePills(t, cx) {
    return h_flex().flex_none().gap(2).children(
      RANGES.map(([id, label]) => chip(t, `cf-range-${id}`, label, (_e, cx) => this.setRange(id, cx), this.range === id)),
    );
  }

  // ---- header / body / footer ----------------------------------------------

  header(t, cx) {
    const account = this.data?.account?.name ?? this.cfg?.account_id ?? "Cloudflare";
    return kitHead(t, {
      icon: "mods/cloudflare/cloud.svg",
      title: "Cloudflare",
      aside: "",
      tint: false,
      buttons: [
        div().flex_none().max_w(160).truncate().text_size(size.meta).text_color(t.dim).tooltip(account).child(account),
        this.iconButton(t, "cf-refresh", svg("mods/github/icons/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.loading),
      ],
    });
  }

  zone(t) {
    const zone = this.data?.zones?.[0];
    if (!zone) return this.emptyNote(t, "No zone visible to this token.");
    const sub = this.data?.subdomain?.subdomain;
    return v_flex().gap(2)
      .child(h_flex().h(26).px(8).gap(7).items_center()
        .child(div().size(6).flex_none().rounded(3).bg(zone.status === "active" ? t.ansi2 : t.ansi3))
        .child(div().flex_none().text_size(13).font_medium().child(zone.name))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(zone.plan?.name ?? ""))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).child(zone.status ?? "")))
      .when(Boolean(sub), (el) => el.child(this.metric(t, "Workers subdomain", `${sub}.workers.dev`, t.muted)));
  }

  overview(t) {
    const d = this.data;
    const r2Bytes = d.r2.reduce((n, b) => n + (d.r2Stats?.[b.name]?.bytes ?? 0), 0);
    const d1Bytes = d.d1.reduce((n, db) => n + (db.file_size ?? 0), 0);
    return v_flex().gap(2)
      .children([
        ["Workers", String(d.workers.length)],
        ["Pages", String(d.pages.length)],
        ["R2", d.r2.length ? fmtBytes(r2Bytes) : "0"],
        ["D1", d.d1.length ? fmtBytes(d1Bytes) : "0"],
        ["KV", String(d.kv.length)],
        ["Vectorize", String(d.vectorize.length)],
      ].map(([label, value]) => this.metric(t, label, value)));
  }

  traffic(t, narrow, cx) {
    const traffic = this.data?.traffic;
    const head = h_flex().h(24).flex_none().items_center().gap(6)
      .child(div().text_size(11).font_medium().text_color(t.dim).child("Traffic"))
      .child(div().flex_1())
      .child(this.rangePills(t, cx));
    if (!traffic) return v_flex().gap(2).child(head).child(this.emptyNote(t, "Traffic analytics unavailable for this token."));
    const { points, totals } = traffic;
    const cached = totals.requests ? Math.round((totals.cached / totals.requests) * 100) : 0;
    return v_flex().gap(6)
      .child(head)
      .child(this.chart(t, points, narrow))
      .child(h_flex().gap_y(2).gap_x(12).flex_wrap().text_size(11.5)
        .child(this.inlineMetric(t, "Requests", fmtNum(totals.requests)))
        .child(this.inlineMetric(t, "Bandwidth", fmtBytes(totals.bytes)))
        .child(this.inlineMetric(t, "Cached", `${cached}%`))
        .child(this.inlineMetric(t, "Threats", fmtNum(totals.threats))));
  }

  inlineMetric(t, label, value) {
    return h_flex().flex_none().gap(4).items_center()
      .child(div().text_color(t.dim).child(label))
      .child(div().text_color(t.foreground).font_medium().child(value));
  }

  workers(t, narrow) {
    const d = this.data;
    const stats = d.workerStats ?? {};
    const rows = d.workers.map((w) => ({ name: w.id, ...(stats[w.id] ?? { requests: 0, errors: 0 }) }))
      .sort((a, b) => b.requests - a.requests);
    const max = Math.max(1, ...rows.map((r) => r.requests));
    return v_flex().gap(1)
      .child(this.heading(t, "Workers", String(rows.length)))
      .children(this.unavailable(t, "workerStats"))
      .children(rows.map((r) =>
        this.row(t, `cf-worker-${r.name}`, () =>
          openUrl(`https://dash.cloudflare.com/${d.accountId}/workers/services/view/${encodeURIComponent(r.name)}`),
          (cx) => this.copy(r.name, cx))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(r.name))
          .when(!narrow, (el) => el.child(div().w(40).flex_none().h(4).rounded(2).bg("#00000000").overflow_hidden()
            .child(div().h_full().w(`${Math.round((r.requests / max) * 100)}%`).rounded(2).bg(t.accent))))
          .child(div().flex_none().text_size(11.5).text_color(t.muted).child(fmtNum(r.requests)))
          .when(r.errors > 0, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.blocked).child("err")))));
  }

  pages(t, narrow) {
    const d = this.data;
    return v_flex().gap(1)
      .child(this.heading(t, "Pages", String(d.pages.length)))
      .children(this.unavailable(t, "pages"))
      .children(d.pages.map((p) =>
        v_flex().id(`cf-page-${p.name}`).py(4).px(8).gap(1).rounded(7).cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click(() => openUrl(`https://dash.cloudflare.com/${d.accountId}/pages/view/${encodeURIComponent(p.name)}`))
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(p.name))
            .child(div().flex_none().text_size(10.5).text_color(t.dim)
              .child(p.latest_deployment?.created_on ? ago(p.latest_deployment.created_on) : "none")))
          .when(!narrow, (el) => el.child(div().text_size(10.5).text_color(t.dim).truncate()
            .child((p.domains ?? []).join(" · "))))));
  }

  r2(t) {
    const d = this.data;
    const stats = d.r2Stats ?? {};
    return v_flex().gap(1)
      .child(this.heading(t, "R2", `${d.r2.length} buckets`))
      .children(this.unavailable(t, "r2Stats"))
      .children(d.r2.map((b) => {
        const s = stats[b.name];
        return this.row(t, `cf-r2-${b.name}`, () =>
          openUrl(`https://dash.cloudflare.com/${d.accountId}/r2/default/buckets/${encodeURIComponent(b.name)}`),
          (cx) => this.copy(b.name, cx))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(b.name))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(s ? `${fmtNum(s.objects)} obj` : ""))
          .child(div().flex_none().text_size(11.5).text_color(t.muted).child(s ? fmtBytes(s.bytes) : "–"));
      }));
  }

  d1(t, narrow) {
    const d = this.data;
    const stats = d.d1Stats ?? {};
    return v_flex().gap(1)
      .child(this.heading(t, "D1", String(d.d1.length)))
      .children(this.unavailable(t, "d1Stats"))
      .children(d.d1.map((db) => {
        const id = db.uuid ?? db.id;
        const s = stats[id];
        return v_flex().id(`cf-d1-${id}`).py(4).px(8).gap(1).rounded(7).cursor_pointer()
          .hover((h) => h.bg(t.hover))
          .on_click(() => openUrl(`https://dash.cloudflare.com/${d.accountId}/workers/d1/databases/${id}`))
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(db.name))
            .child(div().flex_none().text_size(11.5).text_color(t.muted).child(fmtBytes(db.file_size ?? 0))))
          .when(!narrow && Boolean(s), (el) => el.child(div().text_size(10.5).text_color(t.dim).truncate()
            .child(`${fmtNum(s.reads)} reads · ${fmtNum(s.writes)} writes · ${fmtNum(s.rowsRead)} rows read`)));
      }));
  }

  kv(t) {
    const d = this.data;
    return v_flex().gap(1)
      .child(this.heading(t, "KV", String(d.kv.length)))
      .children(this.unavailable(t, "kv"))
      .children(d.kv.map((ns) =>
        this.row(t, `cf-kv-${ns.id}`, () => openUrl(`https://dash.cloudflare.com/${d.accountId}/workers/kv/namespaces/${ns.id}`),
          (cx) => this.copy(ns.title, cx))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(ns.title))
          .child(div().flex_none().text_size(10.5).text_color(t.dim).child(ns.id.slice(0, 8)))));
  }

  vectorize(t) {
    const d = this.data;
    return v_flex().gap(1)
      .child(this.heading(t, "Vectorize", String(d.vectorize.length)))
      .children(this.unavailable(t, "vectorize"))
      .children(d.vectorize.map((ix) =>
        this.row(t, `cf-vec-${ix.name}`, () => openUrl(`https://dash.cloudflare.com/${d.accountId}/ai/vectorize`),
          (cx) => this.copy(ix.name, cx))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(ix.name))));
  }

  body(t, narrow, cx) {
    return kitBody("cf-body").gap(14).px(8)
      .child(v_flex().gap(2).child(this.heading(t, "Account")).child(this.zone(t)).child(this.overview(t)))
      .child(this.traffic(t, narrow, cx))
      .child(this.workers(t, narrow))
      .child(this.pages(t, narrow))
      .child(this.r2(t))
      .child(this.d1(t, narrow))
      .child(this.kv(t))
      .child(this.vectorize(t));
  }

  footer(t) {
    const errors = this.data?.errors?.length ?? 0;
    return foot(t,
      errors ? `${errors} section${errors === 1 ? "" : "s"} unavailable` : this.updatedAt ? `Updated ${clock(this.updatedAt)}` : "Not loaded",
      this.copied ? "Copied" : "Read-only");
  }

  // ---- screens --------------------------------------------------------------

  loadingScreen(t) {
    return loading(t, "Reading your Cloudflare account…");
  }

  errorScreen(t, cx) {
    return v_flex().flex_1().min_h(0).overflow_y_scrollbar().mode("hover").p(8).gap(10)
      .child(errorBox(t, "Cloudflare didn't answer", this.error ?? "Unknown error", [
        chip(t, "cf-retry", "Try again", () => this.load(cx), true),
        chip(t, "cf-other-token", "Use another token", () => this.useAnotherToken(cx)),
      ]));
  }

  setup(t, cx) {
    const step = (n, title, body) =>
      h_flex().gap(8).items_start()
        .child(div().w(14).flex_none().text_size(12).font_medium().text_color(t.dim).child(`${n}.`))
        .child(v_flex().gap(1).flex_1().min_w(0)
          .child(div().text_size(12.5).font_medium().child(title))
          .child(div().text_size(11.5).line_height("16px").text_color(t.muted).child(body)));
    const field = (label, state, key) =>
      v_flex().gap(3)
        .child(div().text_size(10.5).font_medium().text_color(t.dim).child(label))
        .child(Input.new(state).h(30).px(8).gap(6).items_center().rounded(7)
          .bg(this.focused === key ? t.selected : t.hover)
          .text_size(12.5).text_color(t.foreground));
    return v_flex().flex_1().min_h(0).overflow_y_scrollbar().mode("hover").p(12).gap(14)
      .child(h_flex().gap(8).items_center()
        .child(image("mods/cloudflare/cloud.svg").size(20))
        .child(v_flex().gap(1).min_w(0)
          .child(div().text_size(14).font_semibold().child("Connect Cloudflare"))
          .child(div().text_size(11.5).text_color(t.muted).truncate().tooltip("Read-only dashboard for your account, zone, Workers, Pages, R2, D1, KV and Vectorize.")
            .child("Read-only dashboard for your account"))))
      .child(v_flex().gap(8)
        .child(step(1, "Create a read-only API token", "Cloudflare dashboard → My Profile → API Tokens → Create Token."))
        .child(step(2, "Use the “Read all resources” template", "Grants read access to your zones and account. Paste it below."))
        .child(step(3, "It stays on this machine", "Saved in ~/.config/herdr-app/cloudflare.json, never shown again."))
        .child(h_flex().gap(6).items_center().pl(22)
          .child(this.flatButton(t, "cf-open-tokens", "Open API tokens", () => openUrl(TOKEN_URL)))
          .child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).tooltip(TOKEN_URL).child(TOKEN_URL))))
      .child(v_flex().gap(8)
        .child(field("API TOKEN", this.token, "token"))
        .child(field("ACCOUNT ID (OPTIONAL)", this.account, "account"))
        .child(h_flex().gap(6).items_center()
          .child(this.flatButton(t, "cf-save", this.saving ? "Saving…" : "Save", (_e, cx) => this.save(cx), true))
          .child(this.flatButton(t, "cf-recheck", "Check again", (_e, cx) => this.load(cx)))
          .when(this.saved, (el) => el.child(div().text_size(11.5).text_color(t.ansi2).child("Saved")))
          .when(Boolean(this.error), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.blocked).child(this.error)))))
      .child(div().text_size(10.5).text_color(t.dim)
        .child("Without billing permissions, usage is shown from what the API exposes (R2, D1, Workers, traffic)."));
  }

  render(cx) {
    const t = theme();
    const zoom = settings().zoom || 1;
    const narrow = this.width / zoom < NARROW;
    const root = v_flex().id("cloudflare").size_full().min_h(0)
      .bg(t.background).text_color(t.foreground).track_focus(this.handle)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .when(Boolean(props()?.overlay), (el) =>
        el.on_key_down((e, cx) => {
          if (e.key !== "escape") return;
          closeOverlay(props().overlay);
          cx.stop_propagation();
        }));

    if (!this.cfg?.api_token && !this.loading) return root.child(this.setup(t, cx));
    if (!this.ready) return root.child(this.loadingScreen(t));
    if (this.error && !this.data) return root.child(this.errorScreen(t, cx));
    return root
      .child(this.header(t, cx))
      .child(this.body(t, narrow, cx))
      .child(this.footer(t));
  }
}
