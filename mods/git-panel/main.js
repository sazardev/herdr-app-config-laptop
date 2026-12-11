// Git panel (VS Code style): the focused terminal's repo — commit box, staged and
// unstaged changes with inline diffs, stage / unstage / discard, pull / push,
// pull requests and the commit graph.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, panes, focused, exec, hc, readTextFile, watchFolder, theme, settings, run, window } from "herdr";

// As a pane this copy belongs to its tab: shown when a git-panel pane is in
// the shown tab and not zoomed over, and its repo anchor is a terminal pane
// of that tab (its own pane has no folder). A pane copy is not told its
// pane id, so identification is by mod + shown tab. Copies elsewhere (a
// layout host) keep the focused pane's repo, as before.
function shownTab() {
  return spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id ?? null;
}

function shown() {
  const tab = shownTab();
  const pane = tab ? panes().find((p) => p.tab === tab && p.mod === "git-panel") : null;
  if (!pane) return !panes().some((p) => p.mod === "git-panel");
  return !panes().some((p) => p.tab === pane.tab && p.zoomed && p.pane !== pane.pane);
}

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const tab = shownTab();
  const mine = tab ? panes().find((p) => p.tab === tab && p.mod === "git-panel") : null;
  if (mine) {
    const anchor = panes().find((p) => p.tab === mine.tab && p.terminal)
      ?? panes().find((p) => p.tab === mine.tab);
    return { cwd: anchor?.cwd || space?.folder, on: space?.machine ?? null, terminal: anchor?.terminal ?? null };
  }
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, terminal: f?.terminal ?? pane?.terminal ?? null };
}
const key = () => JSON.stringify(location());

// Herdr reports the folder of a terminal's foreground program. A wrapper that
// owns the terminal (ghost-complete, some multiplexers) never changes folder,
// so `cd` in the shell under it goes unseen. Walk down from the foreground
// process and take the deepest shell's folder instead.
const WALK = `p=$1; out=""
while [ -n "$p" ]; do
  c=$(ps -o comm= -p "$p" 2>/dev/null)
  case "\${c##*/}" in zsh|-zsh|bash|-bash|fish|-fish|sh|-sh|nu|xonsh) out=$(lsof -a -p "$p" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p');; esac
  p=$(pgrep -P "$p" 2>/dev/null | head -1)
done
printf %s "$out"`;
async function realCwd({ cwd, on, terminal }) {
  if (on || !terminal || terminal.includes("/")) return cwd;
  try {
    const g = await hc(["get", terminal, "--json"]);
    const fg = JSON.parse(g.stdout)?.foreground;
    if (!fg?.pid) return fg?.cwd || cwd;
    const r = await exec("sh", ["-c", WALK, "sh", String(fg.pid)]);
    return r.stdout.trim() || fg.cwd || cwd;
  } catch { return cwd; }
}

// Reads write nothing under .git, so the folder watch doesn't wake itself up.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const SEP = "\x1f";
const PR_EVERY = 5 * 60 * 1000;

function openUrl(url) {
  const p = window()?.platform;
  const [cmd, args] = p === "macos" ? ["open", [url]] : p === "windows" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  exec(cmd, args).catch(() => {});
}
const DIFF_MAX = 600;

function githubRepo(url) {
  const m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}
function ago(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)}d`;
  return `${Math.round(s / 86400 / 30)}mo`;
}
function diffRows(lines) {
  let old = 0, next = 0;
  return lines.map((line) => {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (m) { old = +m[1]; next = +m[2]; return { kind: "@", text: line }; }
    const kind = line[0], text = line.slice(1) || " ";
    if (kind === "-") return { kind, number: old++, text };
    if (kind === "+") return { kind, number: next++, text };
    if (kind === " ") { old++; return { kind, number: next++, text }; }
    return { kind: "", text: line };
  });
}

export default class Git extends View {
  init(_props, cx) {
    this.reset();
    this.fold = JSON.parse(localStorage.getItem("fold") ?? "{}");
    this.prCache = {}; this.message = ""; this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Message (Enter to commit)" });
    this.input.on("change", (_e, cx) => {
      const had = Boolean(this.message.trim());
      this.message = this.input.value();
      if (had !== Boolean(this.message.trim())) cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.refresh(cx);
    cx.timer.every(5000, (cx) => { if (shown()) this.refresh(cx); });
    cx.timer.every(PR_EVERY, (cx) => { if (shown()) this.loadPrs(cx, true); });
  }

  reset() {
    this.root = null; this.error = null; this.branch = ""; this.upstream = null; this.ahead = 0; this.behind = 0; this.hasHead = true;
    this.files = []; this.graph = []; this.repos = []; this.remotes = []; this.prs = null; this.prError = null;
    this.openCommit = null; this.detail = null; this.openDiff = null; this.diff = []; this.armed = null; this.note = null;
    this.watched = null;
  }

  watch(root, cx) {
    if (this.on || this.watched === root) return;
    this.watched = root;
    cx.spawn(async (cx) => {
      try {
        while (this.watched === root) {
          await watchFolder(root);
          if (this.watched === root) this.refresh(cx);
        }
      } catch { this.watched = null; }
    });
  }

  git(args, read = true) {
    return exec("git", [...(read ? READ : []), ...args], { cwd: this.root, on: this.on });
  }

  refresh(cx) {
    if (this.loading) { this.again = true; return; }
    const loc = location(), context = key();
    if (context !== this.context) { this.context = context; this.reset(); }
    if (!loc.cwd) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const cwd = await realCwd(loc), on = loc.on;
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (key() !== context) return;
        if (top.code !== 0) { this.reset(); this.error = `Not a git repository: ${cwd}`; return; }
        const root = top.stdout.trim(), git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
        const [branch, counts, status, log, remotes, upstream, head] = await Promise.all([
          git(["rev-parse", "--abbrev-ref", "HEAD"]),
          git(["rev-list", "--left-right", "--count", "@{upstream}...HEAD"]),
          git(["status", "--porcelain=v1", "-z", "--untracked-files=all"]),
          git(["log", "--graph", "--date-order", "-n", "120", "--branches", "--remotes", "--tags", "HEAD",
            `--format=${SEP}%h${SEP}%D${SEP}%s${SEP}%an${SEP}%cr`]),
          git(["remote", "-v"]),
          git(["rev-parse", "--abbrev-ref", "@{upstream}"]),
          git(["rev-parse", "--verify", "HEAD"]),
        ]);
        if (key() !== context) return;
        if (root !== this.root) { const ctx = this.context; this.reset(); this.context = ctx; }

        const files = [];
        const entries = status.stdout.split("\0");
        for (let i = 0; i < entries.length && files.length < 1000; i++) {
          const e = entries[i];
          if (e.length < 4) continue;
          const x = e[0], y = e[1], path = e.slice(3);
          if (x === "R" || x === "C") i++; // the rename's source path follows
          if (x === "?") files.push({ path, kind: "unstaged", code: "U", untracked: true });
          else {
            if (x !== " ") files.push({ path, kind: "staged", code: x });
            if (y !== " ") files.push({ path, kind: "unstaged", code: y });
          }
        }
        const graph = log.stdout.split("\n").filter((l) => l.length).map((line) => {
          const at = line.indexOf(SEP);
          if (at < 0) return { lanes: line };
          const [hash, refs, subject, author, when] = line.slice(at + 1).split(SEP);
          return { lanes: line.slice(0, at).trimEnd(), hash, refs: refs ? refs.split(", ") : [], subject, author, when };
        });
        const remoteNames = [...new Set(remotes.stdout.split("\n").map((l) => l.split(/\s+/)[0]).filter(Boolean))];
        const repos = [...new Set(remotes.stdout.split("\n").map((l) => githubRepo(l.split(/\s+/)[1] ?? "")).filter(Boolean))];

        this.root = root; this.on = on; this.error = null; this.hasHead = head.code === 0;
        this.branch = branch.stdout.trim();
        this.upstream = upstream.code === 0 ? upstream.stdout.trim() : null;
        if (counts.code === 0) { const [b, a] = counts.stdout.trim().split(/\s+/).map(Number); this.behind = b || 0; this.ahead = a || 0; }
        else { this.ahead = 0; this.behind = 0; }
        this.files = files; this.graph = graph; this.remotes = remoteNames;
        const reposChanged = repos.join() !== this.repos.join();
        this.repos = repos;
        this.watch(root, cx);
        if (reposChanged || this.prBranch !== this.branch) this.loadPrs(cx, false);
        if (this.openDiff) {
          const [kind, path] = this.openDiff.split("\0");
          const f = files.find((f) => f.kind === kind && f.path === path);
          if (f) await this.loadDiff(f); else { this.openDiff = null; this.diff = []; }
        }
      } catch (e) { if (key() === context) this.error = String(e); }
      finally {
        this.loading = false; cx.notify();
        if (this.again) { this.again = false; this.refresh(cx); }
      }
    });
  }

  // ---- diffs ----------------------------------------------------------------

  async loadDiff(f) {
    const id = `${f.kind}\0${f.path}`;
    let lines;
    if (f.untracked || (!this.hasHead && f.kind === "staged" && f.code === "A")) {
      const text = await readTextFile(`${this.root}/${f.path}`, { on: this.on }).catch(() => null);
      if (text === null) lines = ["Cannot preview this file (binary, too large, or unreadable)"];
      else if (text.includes("\0")) lines = ["Binary file"];
      else { const body = text.replace(/\n$/, "").split("\n"); lines = [`@@ -0,0 +1,${body.length} @@`, ...body.map((l) => `+${l}`)]; }
    } else {
      const r = await this.git(["diff", ...(f.kind === "staged" ? ["--cached"] : []), "--no-ext-diff", "--no-textconv", "--no-color", "--", f.path]);
      const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@"));
      lines = r.code !== 0 ? [r.stderr.trim()] : first < 0 ? ["No text diff (binary or mode change)"] : all.slice(first);
    }
    if (this.openDiff !== id) return;
    const more = lines.length - DIFF_MAX;
    this.diff = diffRows(lines.slice(0, DIFF_MAX).map((l) => l.length > 2000 ? l.slice(0, 2000) + "…" : l));
    if (more > 0) this.diff.push({ kind: "", text: `… ${more} more lines` });
  }

  toggleDiff(f, cx) {
    const id = `${f.kind}\0${f.path}`;
    if (this.openDiff === id) { this.openDiff = null; this.diff = []; cx.notify(); return; }
    this.openDiff = id; this.diff = []; cx.notify();
    cx.spawn(async (cx) => { await this.loadDiff(f).catch((e) => { this.diff = diffRows([String(e)]); }); cx.notify(); });
  }

  // ---- actions --------------------------------------------------------------

  act(label, steps, cx) {
    if (this.busy || !this.root) return;
    this.busy = label; this.note = null; this.armed = null; cx.notify();
    cx.spawn(async (cx) => {
      try {
        for (const args of steps) {
          const r = await this.git(args, false);
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").slice(-3).join("\n"));
        }
        return true;
      } catch (e) { this.note = `${label} failed: ${e.message ?? e}`; return false; }
      finally { this.busy = null; this.refresh(cx); cx.notify(); }
    });
  }

  stage(paths, cx) { this.act("Stage", [["add", "-A", "--", ...paths]], cx); }
  unstage(paths, cx) {
    this.act("Unstage", [this.hasHead ? ["restore", "--staged", "--", ...paths] : ["rm", "--cached", "-r", "-q", "--", ...paths]], cx);
  }
  discard(f, cx) {
    this.act("Discard", [f.untracked ? ["clean", "-f", "-q", "--", f.path] : ["restore", "--", f.path]], cx);
  }
  commit(cx) {
    const message = this.message.trim();
    if (!message || this.busy || !this.root || !this.files.length) return;
    const staged = this.files.some((f) => f.kind === "staged");
    this.act("Commit", [...(staged ? [] : [["add", "-A"]]), ["commit", "-q", "-m", message]], cx);
    this.message = ""; this.input.set_value("");
  }
  sync(cx) {
    const steps = [];
    if (this.behind) steps.push(["pull", "--ff-only", "-q"]);
    if (this.ahead || !this.behind) steps.push(["push", "-q"]);
    this.act(this.behind && this.ahead ? "Sync" : this.behind ? "Pull" : "Push", steps, cx);
  }
  publish(cx) {
    const remote = this.remotes.length === 1 ? this.remotes[0] : null;
    if (!remote) { this.note = `No upstream for ${this.branch}. Several remotes (${this.remotes.join(", ")}): run git push -u <remote> ${this.branch}`; cx.notify(); return; }
    this.act("Publish", [["push", "-q", "-u", remote, this.branch]], cx);
  }

  // ---- pull requests --------------------------------------------------------

  // From every github.com remote (a fork's and its upstream's). `gh` when
  // installed (private repos, higher limits), else the public API.
  async ghJson(path) {
    if (this.hasGh !== false) {
      try {
        const r = await exec("gh", ["api", path]);
        this.hasGh = true;
        if (r.code === 0) return JSON.parse(r.stdout);
        throw new Error((r.stderr || r.stdout).trim().split("\n")[0]);
      } catch (e) { if (this.hasGh) throw e; this.hasGh = false; }
    }
    const res = await fetch(`https://api.github.com/${path}`, { headers: { Accept: "application/vnd.github+json", "User-Agent": "herdr-git-panel" } });
    if (!res.ok) throw new Error(res.status === 403 ? "GitHub rate limit reached (install gh to sign in)" : `GitHub ${res.status}`);
    return res.json();
  }

  loadPrs(cx, force) {
    const repos = this.repos, branch = this.branch, context = this.context, root = this.root;
    if (!repos.length) { this.prs = []; return; }
    const cacheKey = repos.join() + "|" + branch, cached = this.prCache[cacheKey];
    this.prBranch = branch;
    if (!force && cached && Date.now() - cached.at < PR_EVERY) { this.prs = cached.prs; cx.notify(); return; }
    if (this.prLoading) return;
    this.prLoading = true; cx.notify();
    cx.spawn(async (cx) => {
      try {
        const owners = repos.map((r) => r.split("/")[0]);
        const lists = await Promise.all(repos.flatMap((repo) => [
          this.ghJson(`repos/${repo}/pulls?state=open&per_page=30&sort=updated&direction=desc`),
          ...(branch && branch !== "HEAD" ? owners.map((o) => this.ghJson(`repos/${repo}/pulls?state=all&per_page=5&head=${o}:${encodeURIComponent(branch)}`)) : []),
        ]));
        const seen = new Map();
        for (const pr of lists.flat()) {
          if (seen.has(pr.html_url)) continue;
          const headOwner = pr.head?.repo?.owner?.login ?? pr.head?.user?.login ?? "";
          seen.set(pr.html_url, {
            number: pr.number, title: pr.title, url: pr.html_url, author: pr.user?.login ?? "",
            head: pr.head?.ref ?? "", headOwner, base: pr.base?.ref ?? "", repo: pr.base?.repo?.full_name ?? "",
            draft: pr.draft, state: pr.merged_at ? "merged" : pr.state, updated: pr.updated_at,
            mine: pr.head?.ref === branch && owners.includes(headOwner),
          });
        }
        const prs = [...seen.values()].sort((a, b) => (b.mine - a.mine) || Date.parse(b.updated) - Date.parse(a.updated));
        this.prCache[cacheKey] = { at: Date.now(), prs };
        if (this.context === context && this.root === root) { this.prs = prs; this.prError = null; }
      } catch (e) { if (this.context === context) this.prError = String(e.message ?? e); }
      finally { this.prLoading = false; cx.notify(); }
    });
  }

  toggleCommit(hash, cx) {
    if (this.openCommit === hash) { this.openCommit = null; cx.notify(); return; }
    this.openCommit = hash; this.detail = null; cx.notify();
    cx.spawn(async (cx) => {
      const r = await this.git(["show", "--no-color", "--stat=200,150", "--format=%an <%ae>%n%cd%n%n%B", "--date=format:%Y-%m-%d %H:%M", hash]);
      if (this.openCommit === hash) this.detail = r.code === 0 ? r.stdout.trimEnd().split("\n").slice(0, 80) : [r.stderr.trim()];
      cx.notify();
    });
  }

  toggle(id, cx) {
    this.fold[id] = !this.fold[id];
    localStorage.setItem("fold", JSON.stringify(this.fold));
    cx.notify();
  }

  // ---- view -----------------------------------------------------------------

  iconBtn(id, label, title, t, fn, color) {
    return div().id(id).size(24).flex().flex_none().items_center().justify_center().rounded(6).text_size(12.5)
      .text_color(color ?? t.muted).cursor_pointer().hover((s) => s.bg(t.raised).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); }).child(label);
  }

  section(id, title, count, t, body, actions) {
    const folded = this.fold[id];
    return v_flex().flex_none()
      .child(h_flex().id(`sec-${id}`).h(24).px(8).gap(6).items_center().cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_hover((h, cx) => { this.hoverSec = h ? id : this.hoverSec === id ? null : this.hoverSec; cx.notify(); })
        .on_click((_e, cx) => this.toggle(id, cx))
        .child(svg(folded ? "mods/files/chevron-right.svg" : "mods/files/chevron-down.svg").size(12).text_color(t.dim))
        .child(div().text_size(11).font_medium().text_color(t.dim).child(title))
        .child(div().flex_1())
        .when(Boolean(actions) && this.hoverSec === id, (e) => e.children(actions))
        .when(count !== null, (e) => e.child(div().px(5).rounded(8).bg(t.raised).text_size(10).text_color(t.muted).child(String(count)))))
      .when(!folded, (e) => e.child(body));
  }

  empty(text, t) { return div().px(8).py(2).text_size(11.5).text_color(t.dim).child(text); }

  diffView(t, mono) {
    return v_flex().mx(8).mb(6).py(4).rounded(6).border_1().border_color(t.border).bg(t.canvas).font_family(mono).text_size(11).overflow_hidden()
      .children(this.diff.length ? this.diff.map((r) => r.kind === "@"
        ? div().px(8).h(18).flex_none().truncate().text_color(t.dim).bg(t.raised).child(r.text)
        : h_flex().h(17).flex_none().gap(8).when(r.kind === "+", (e) => e.bg(t.ansi2 + "22")).when(r.kind === "-", (e) => e.bg(t.ansi1 + "22"))
          .child(div().w(30).flex_none().text_right().text_color(t.dim).child(r.number === undefined ? "" : String(r.number)))
          .child(div().w(8).flex_none().text_color(r.kind === "+" ? t.ansi2 : r.kind === "-" ? t.ansi1 : t.dim).child(r.kind === " " ? "" : r.kind))
          .child(div().flex_1().min_w(0).truncate().child(r.text)))
        : [div().px(8).text_color(t.dim).child("Loading…")]);
  }

  fileRows(list, t, mono) {
    const color = (f) => f.untracked || f.code === "A" ? t.ansi2 : f.code === "D" ? t.ansi1 : f.code === "U" ? t.ansi1 : t.blocked;
    return v_flex().py(2).children(list.slice(0, 200).map((f) => {
      const id = `${f.kind}\0${f.path}`, parts = f.path.split("/"), name = parts.pop(), hover = this.hoverFile === id, open = this.openDiff === id;
      const armed = this.armed === id;
      const actions = f.kind === "staged"
        ? [this.iconBtn(`u-${id}`, svg("mods/workspace-chrome/minus.svg").size(13), "Unstage", t, (cx) => this.unstage([f.path], cx))]
        : [armed
            ? div().id(`d-${id}`).px(6).h(20).flex().items_center().rounded(4).bg(t.ansi1).text_color(t.background).text_size(11).cursor_pointer()
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => { cx.stop_propagation(); this.discard(f, cx); }).child(f.untracked ? "Delete?" : "Discard?")
            : this.iconBtn(`d-${id}`, svg("mods/git-panel/icons/undo.svg").size(13), "Discard", t, (cx) => { this.armed = id; cx.notify(); }),
           this.iconBtn(`s-${id}`, svg("mods/workspace-chrome/plus.svg").size(13), "Stage", t, (cx) => this.stage([f.path], cx))];
      return v_flex()
        .child(h_flex().id(`f-${id}`).h(28).pl(22).pr(8).gap(6).items_center().text_size(11.5).cursor_pointer()
          .when(open, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_hover((h, cx) => { if (h) this.hoverFile = id; else if (this.hoverFile === id) { this.hoverFile = null; if (this.armed === id) this.armed = null; } cx.notify(); })
          .on_click((_e, cx) => this.toggleDiff(f, cx))
          .child(h_flex().flex_1().min_w(0).items_center()
            .child(div().flex_none().max_w(220).truncate().when(f.code === "D", (e) => e.line_through()).child(name))
            .child(div().pl(6).flex_1().min_w(0).truncate().text_color(t.dim).text_size(11).child(parts.join("/"))))
          .when(hover || armed, (e) => e.children(actions))
          .child(div().w(12).flex_none().text_right().text_size(11).font_family(mono).text_color(color(f)).child(f.code)))
        .when(open, (e) => e.child(this.diffView(t, mono)));
    })).when(list.length > 200, (e) => e.child(this.empty(`…and ${list.length - 200} more`, t)));
  }

  graphBody(t, mono) {
    if (!this.graph.length) return this.empty(this.loading ? "Loading…" : "No commits yet", t);
    const lane = [t.ansi4, t.ansi5, t.ansi2, t.ansi3, t.ansi6, t.ansi1];
    const lanes = (s) => h_flex().flex_none().font_family(mono).text_size(12).children([...s].map((ch, i) =>
      div().w(7).flex_none().text_color(ch === "*" ? t.foreground : lane[Math.floor(i / 2) % lane.length]).child(ch === "*" ? "●" : ch)));
    const refPill = (r) => {
      const head = r.startsWith("HEAD -> "), name = head ? r.slice(8) : r, tag = name.startsWith("tag: "), remote = name.includes("/") && !tag;
      const c = head ? t.accent : tag ? t.ansi3 : remote ? t.ansi5 : t.ansi2;
      return div().flex_none().px(5).rounded(4).bg(`${c}22`).text_color(c).text_size(10).max_w(150).truncate().tooltip(tag ? name.slice(5) : name).child(tag ? name.slice(5) : name);
    };
    return v_flex().py(4).children(this.graph.map((row) => {
      if (!row.hash) return h_flex().h(18).px(8).child(lanes(row.lanes));
      const open = this.openCommit === row.hash, refs = row.refs.filter((r) => r !== "HEAD" && !r.endsWith("/HEAD"));
      return v_flex()
        .child(h_flex().id(`c-${row.hash}`).h(22).px(8).gap(6).items_center().cursor_pointer().when(open, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.toggleCommit(row.hash, cx))
          .child(lanes(row.lanes))
          .children(refs.slice(0, 3).map(refPill))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).child(row.subject))
          .child(div().flex_none().text_size(10).text_color(t.dim).child(row.when.replace(/ ago$/, ""))))
        .when(open, (e) => e.child(v_flex().mx(8).my(4).p(8).rounded(6).bg(t.raised).font_family(mono).text_size(11)
          .child(h_flex().gap(8).pb(4).child(div().text_color(t.accent).child(row.hash)).child(div().text_color(t.dim).truncate().child(row.author)))
          .children((this.detail ?? ["Loading…"]).map((l) => div().truncate().text_color(/\|\s+\d+/.test(l) ? t.muted : t.foreground).child(l || " ")))));
    }));
  }

  prBody(t) {
    if (!this.repos.length) return this.empty(this.root ? "No GitHub remote" : "—", t);
    if (this.prError && !this.prs?.length) return this.empty(this.prError, t);
    if (!this.prs) return this.empty("Loading pull requests…", t);
    if (!this.prs.length) return this.empty(`No open pull requests on ${this.repos.join(", ")}`, t);
    const stateColor = (p) => p.state === "merged" ? t.ansi5 : p.state === "closed" ? t.ansi1 : p.draft ? t.dim : t.ansi2;
    const stateLabel = (p) => p.state === "merged" ? "merged" : p.state === "closed" ? "closed" : p.draft ? "draft" : "open";
    return v_flex().py(4).children(this.prs.map((p) =>
      v_flex().id(`pr-${p.url}`).px(8).py(6).gap(2).cursor_pointer().when(p.mine, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_click(() => openUrl(p.url))
        .child(h_flex().gap(6).items_center()
          .child(div().flex_none().text_size(11).text_color(stateColor(p)).child("●"))
          .child(div().flex_none().text_size(12).text_color(t.dim).child(`#${p.number}`))
          .child(div().flex_1().min_w(0).truncate().text_size(12).child(p.title)))
        .child(h_flex().pl(16).gap(6).text_size(10).text_color(t.dim)
          .child(div().text_color(stateColor(p)).child(stateLabel(p)))
          .when(p.mine, (e) => e.child(div().text_color(t.accent).child("this branch")))
          .child(div().flex_1().min_w(0).truncate().child(`${p.headOwner}:${p.head} → ${p.base}`))
          .child(div().flex_none().child(`${p.author} · ${ago(p.updated)}`)))
        .when(this.repos.length > 1, (e) => e.child(div().pl(16).text_size(10).text_color(t.dim).truncate().child(p.repo)))));
  }

  render(cx) {
    if (key() !== this.context) this.refresh(cx);
    const t = theme(), mono = settings().font_family ?? "JetBrains Mono";
    const name = this.root ? this.root.split("/").pop() : "Source Control";
    const staged = this.files.filter((f) => f.kind === "staged"), unstaged = this.files.filter((f) => f.kind === "unstaged");
    const canCommit = Boolean(this.message.trim() && this.root && this.files.length && !this.busy);
    const syncLabel = !this.upstream ? (this.remotes.length && this.hasHead && this.branch !== "HEAD" ? "Publish branch" : null) : this.behind || this.ahead ? `Sync  ↓${this.behind} ↑${this.ahead}` : null;
    return v_flex().id("git").size_full().min_h(0).bg(t.background)
      .text_color(t.foreground).text_size(12.5).track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape" && this.typing) { this.typing = false; this.handle.focus(); cx.stop_propagation(); cx.notify(); } })
      // header
      .child(v_flex().flex_none().px(8).pt(2).pb(8).gap(8)
        .child(h_flex().h(36).gap(7).items_center()
          .child(svg("mods/workspace-chrome/git-branch.svg").size(14).flex_none().text_color(t.dim))
          .child(div().flex_none().font_medium().truncate().tooltip(name).child(name))
          .when(Boolean(this.root), (e) => e.child(div().px(5).rounded(4).bg(t.raised).text_size(10.5).text_color(t.accent).max_w(180).truncate().tooltip(this.branch).child(this.branch)))
          .child(div().flex_1())
          .when(Boolean(this.loading || this.prLoading || this.busy), (e) => e.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.dim).spin(900)))
          .child(this.iconBtn("git-refresh", svg("mods/github/icons/refresh.svg").size(13), "Refresh", t, (cx) => { this.refresh(cx); this.loadPrs(cx, true); }))
          .child(this.iconBtn("git-close", svg("mods/workspace-chrome/x.svg").size(13), "Close pane", t, () => {
            const tab = shownTab();
            const pane = tab ? panes().find((p) => p.tab === tab && p.mod === "git-panel") : null;
            if (pane) run("pane.close", { pane: pane.pane });
          })))
        .when(Boolean(this.root), (e) => e
          .child(div().id("commit-message").h(32).px(10).flex().items_center().rounded(6).border_1().border_color(this.typing ? t.accent : t.input).bg(t.canvas)
            .cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.input).h_full().text_size(11.5).text_color(t.foreground)))
          .child(h_flex().gap(6)
            .child(div().id("commit").flex_1().h(28).flex().items_center().justify_center().rounded(6).text_size(11.5)
              .bg(canCommit ? t.solid : t.raised).text_color(canCommit ? t.solid_foreground : t.dim)
              .when(canCommit, (e) => e.cursor_pointer().hover((s) => s.opacity(0.9))).on_click((_e, cx) => this.commit(cx))
              .child(this.busy === "Commit" ? "Committing…" : staged.length || !this.files.length ? "✓ Commit" : "✓ Commit All"))
            .when(Boolean(syncLabel), (e) => e.child(div().id("sync").h(28).px(10).flex().items_center().rounded(6).text_size(11.5).border_1().border_color(t.input)
              .cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.upstream ? this.sync(cx) : this.publish(cx))
              .child(this.busy && this.busy !== "Commit" && ["Sync", "Pull", "Push", "Publish"].includes(this.busy) ? `${this.busy}…` : syncLabel)))))
        .when(Boolean(this.root) && Boolean(this.upstream), (e) => e.child(div().text_size(10).text_color(t.dim).truncate().child(`tracking ${this.upstream}`)))
        .when(Boolean(this.note), (e) => e.child(h_flex().gap(6).items_start().child(div().flex_1().text_size(11).text_color(t.ansi1).child(this.note))
          .child(this.iconBtn("note-x", svg("mods/workspace-chrome/x.svg").size(13), "Dismiss", t, (cx) => { this.note = null; cx.notify(); })))))
      // body
      .child(v_flex().id("git-scroll").flex_1().min_h(0).overflow_y_scrollbar()
        .when(!this.root, (e) => e.child(this.empty(this.error || (this.loading ? "Loading…" : "No folder"), t)))
        .when(Boolean(this.root), (e) => e
          .when(staged.length > 0, (e) => e.child(this.section("staged", "Staged Changes", staged.length, t, this.fileRows(staged, t, mono),
            [this.iconBtn("unstage-all", svg("mods/workspace-chrome/minus.svg").size(13), "Unstage all", t, (cx) => this.unstage(["."], cx))])))
          .child(this.section("changes", "Changes", unstaged.length, t,
            unstaged.length ? this.fileRows(unstaged, t, mono) : this.empty(staged.length ? "No unstaged changes" : "Working tree clean", t),
            unstaged.length ? [this.iconBtn("stage-all", svg("mods/workspace-chrome/plus.svg").size(13), "Stage all", t, (cx) => this.stage(["."], cx))] : null))
          .child(this.section("prs", "Pull Requests", this.prs ? this.prs.length : null, t, this.prBody(t), null))
          .child(this.section("graph", "Graph", this.graph.filter((r) => r.hash).length, t, this.graphBody(t, mono), null))));
  }
}
