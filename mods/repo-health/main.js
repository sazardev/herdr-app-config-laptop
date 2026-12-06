// Repo health: every git repo under one folder (default ~/Projects), with its
// branch, ahead/behind, uncommitted files and last commit, so you see what
// needs attention without opening anything. Click a repo to go to its space
// (or open one there).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { exec, home, theme, checking, window, run, spaces, pickFolder, closeOverlay, props, settings } from "herdr";
import { head, iconButton, empty, loading, errorBox, body, foot, searchField, matches, NARROW, panelShown, size } from "./ui.js";

const POLL = 60000;

// Two git reads per repo instead of four: `status --porcelain=v2 --branch`
// carries the branch, ahead/behind and the changed-file count in one call,
// and one log for the last commit time. Values stay tagged (B/C/D/T).
const SCAN = `root="$1"
[ -d "$root" ] || exit 0
for d in "$root"/*/; do
  [ -e "$d/.git" ] || continue
  printf '@@%s\\n' "$d"
  git -C "$d" status --porcelain=v2 --branch 2>/dev/null | awk '
    /^# branch.head / { b = $3 }
    /^# branch.ab / { a = substr($3, 2); c = substr($4, 2) }
    /^[12u?]/ { n++ }
    END { printf "B %s\\nC %s %s\\nD %d\\n", (b == "" ? "?" : b), a + 0, c + 0, n }'
  printf 'T %s\\n' "$(git -C "$d" log -1 --format=%ct 2>/dev/null || echo 0)"
done`;

function parse(out) {
  const repos = [];
  let cur = null;
  for (const line of out.split("\n")) {
    if (line.startsWith("@@")) {
      const dir = line.slice(2).replace(/\/+$/, "");
      cur = { dir, name: dir.split("/").pop(), branch: "", ahead: 0, behind: 0, dirty: 0, at: 0 };
      repos.push(cur);
      continue;
    }
    if (!cur || !line.trim()) continue;
    const tag = line[0];
    const rest = line.slice(2).trim();
    if (tag === "B") cur.branch = rest;
    else if (tag === "C") { const [a, b] = rest.split(/\s+/).map(Number); cur.ahead = a || 0; cur.behind = b || 0; }
    else if (tag === "D") cur.dirty = Number(rest) || 0;
    else if (tag === "T") cur.at = Number(rest) || 0;
  }
  return repos.sort((a, b) => b.dirty - a.dirty || b.at - a.at || a.name.localeCompare(b.name));
}

const ago = (seconds) => {
  if (!seconds) return "";
  const s = Date.now() / 1000 - seconds;
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`;
  return `${Math.floor(s / 86400 / 30)}mo`;
};

export default class RepoHealth extends View {
  init(_props, cx) {
    this.root = localStorage.getItem("root") || `${home()}/Projects`;
    this.repos = null;
    this.error = null;
    this.busy = false;
    this.copied = null;
    this.width = 368;
    this.filter = "";
    this.search = InputState.new({ placeholder: "Filter repos or branches…" });
    this.search.on("change", (_e, cx) => {
      this.filter = this.search.value();
      cx.notify();
    });
    if (checking()) return;
    this.load(cx);
    cx.timer.every(POLL, (cx) => {
      if (window()?.visible && (props()?.overlay || panelShown("repo-health"))) this.load(cx);
    });
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", SCAN, "sh", this.root], { timeout: 120000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || "couldn't read the folder").trim().split("\n")[0]);
        if (r.stdout === this.lastRaw && this.repos) return; // nothing changed: no redraw
        this.lastRaw = r.stdout;
        this.repos = parse(r.stdout);
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  chooseRoot(cx) {
    cx.spawn(async (cx) => {
      const folder = await pickFolder({ prompt: "Folder with your repos" }).catch(() => null);
      if (!folder) return;
      this.root = folder;
      localStorage.setItem("root", folder);
      this.repos = null;
      this.load(cx);
      cx.notify();
    });
  }

  openRepo(repo) {
    const norm = (p) => (p ?? "").replace(/\/+$/, "");
    const target = spaces().find((s) => norm(s.folder) === norm(repo.dir));
    if (target) run("space.select", { id: target.id });
    else run("space.new", { folder: repo.dir });
  }

  hide() {
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    else run("layout.hide", { id: "panel" });
  }

  // Right-click a repo to copy its path; the footer says so for a moment.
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

  row(t, r, cx) {
    return h_flex().id(`rh-${r.dir}`).h(28).flex_none().px(8).gap(7).items_center().rounded(7)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(`${r.dir}\n${r.branch}${r.ahead ? ` · ↑${r.ahead}` : ""}${r.behind ? ` · ↓${r.behind}` : ""}${r.dirty ? ` · ${r.dirty} changed` : ""}\nRight-click to copy the path`)
      .on_click(() => this.openRepo(r))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.copy(r.dir, cx);
      })
      .child(div().flex_1().min_w(0).truncate().text_size(size.row).child(r.name))
      .when(!this.narrow && r.branch && r.branch !== "?" && r.branch !== "HEAD", (el) => el.child(div().flex_none().max_w(90).truncate()
        .text_size(size.meta).text_color(t.dim).child(r.branch)))
      .when(r.ahead > 0, (el) => el.child(div().flex_none().text_size(size.meta).text_color(t.dim).child(`↑${r.ahead}`)))
      .when(r.behind > 0, (el) => el.child(div().flex_none().text_size(size.meta).text_color(t.dim).child(`↓${r.behind}`)))
      .when(r.dirty > 0, (el) => el.child(div().flex_none().text_size(size.meta).text_color(t.ansi3).child(`●${r.dirty}`)))
      .when(!this.narrow && Boolean(r.at), (el) => el.child(div().flex_none().text_size(size.meta).text_color(t.dim).child(ago(r.at))));
  }

  rootRow(t, cx) {
    return h_flex().id("rh-root").h(24).flex_none().mx(8).px(6).gap(6).items_center().rounded(6)
      .text_size(size.meta).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Change the folder to scan").on_click((_e, cx) => this.chooseRoot(cx))
      .child(svg("mods/workspace-chrome/folder.svg").size(11))
      .child(div().flex_1().min_w(0).truncate().child(this.root))
      .child(div().flex_none().text_size(size.micro).child("change"));
  }

  render(cx) {
    const t = theme();
    this.narrow = this.width / (settings().zoom || 1) < NARROW;
    const dirty = (this.repos ?? []).filter((r) => r.dirty).length;
    const list = body("rh-body").gap(1);
    if (this.error && !this.repos) {
      list.child(errorBox(t, "Couldn't read the repos", this.error,
        [iconButton(t, "rh-retry", svg("mods/workspace-chrome/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]));
    } else if (!this.repos) {
      list.child(loading(t, "Reading repos…"));
    } else if (this.repos.length === 0) {
      list.child(v_flex().px(8).py(4).gap(6)
        .child(empty(t, "No git repos in this folder."))
        .child(h_flex().id("rh-pick").h(24).px(8).flex_none().items_center().rounded(6).bg(t.hover)
          .text_size(size.second).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.selected).text_color(t.foreground))
          .on_click((_e, cx) => this.chooseRoot(cx)).child("Pick another folder")));
    } else {
      const shown = this.repos.filter((r) => matches(this.filter, r.name, r.branch, r.dir));
      list
        .when(this.repos.length > 0 && shown.length === 0, (el) => el.child(empty(t, "Nothing matches the filter.")))
        .children(shown.map((r) => this.row(t, r, cx)));
    }
    return v_flex().id("repo-health").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .child(head(t, {
        icon: "mods/repo-health/icon.svg",
        title: "Repos",
        aside: this.repos ? `${this.repos.length}${dirty ? ` · ${dirty} dirty` : ""}` : "",
        buttons: [
          iconButton(t, "rh-refresh", svg("mods/workspace-chrome/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.busy),
        ],
      }))
      .child(this.rootRow(t, cx))
      .when(Boolean(this.repos), (el) => el.child(searchField(t, this.search)))
      .child(list)
      .child(foot(t, this.repos ? `${this.repos.length} repos` : "", this.copied));
  }
}
