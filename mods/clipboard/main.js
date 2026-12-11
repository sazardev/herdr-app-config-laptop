// Clipboard: Omarchy's clipboard history (~/.local/state/omarchy/
// clipboard-history.json). Click a text entry to copy it back; click an
// image entry to open it. Polls every 8 s while shown, redraw skipped
// while the file is unchanged.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { exec, theme, checking, window, props, home } from "herdr";
import { head, iconButton, empty, loading, errorBox, body, foot, searchField, matches, panelShown, size } from "./ui.js";

const POLL = 8000;
const PATH = `${home()}/.local/state/omarchy/clipboard-history.json`;
const CAP = 120;
// The history file can pass readTextFile's 1 MiB cap (one huge entry is
// enough), so it is read through python3: first 200 entries, text capped
// to a preview. Copying fetches the full entry on demand.
const LIST_SCRIPT = "import json,sys; d=json.load(open(sys.argv[1])); [print(json.dumps({\"i\":i,\"type\":e.get('type','text'),\"text\":(e.get('text') or '')[:300],\"path\":e.get('path') or ''})) for i,e in enumerate(d[:200]) if isinstance(e,dict)]";
const GET_SCRIPT = "import json,sys; print(json.load(open(sys.argv[1]))[int(sys.argv[2])].get('text',''), end='')";

export default class Clipboard extends View {
  init(_props, cx) {
    this.rows = null;
    this.error = null;
    this.busy = false;
    this.copied = null;
    this.note = null;
    this.width = 368;
    this.filter = "";
    this.search = InputState.new({ placeholder: "Filter clipboard…" });
    this.search.on("change", (_e, cx) => {
      this.filter = this.search.value();
      cx.notify();
    });
    if (checking()) return;
    this.load(cx);
    cx.timer.every(POLL, (cx) => {
      if (window()?.visible && (props()?.overlay || panelShown("clipboard"))) this.load(cx);
    });
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("python3", ["-c", LIST_SCRIPT, PATH]);
        if (r.code !== 0) throw new Error((r.stderr || `No readable history at ${PATH}`).trim().split("\n")[0]);
        if (r.stdout === this.lastRaw && this.rows) return;
        this.lastRaw = r.stdout;
        this.rows = r.stdout.split("\n").filter(Boolean).map((line) => JSON.parse(line))
          .filter((e) => e.type === "image" ? e.path : e.text !== "")
          .map((e) => e.type === "image"
            ? { i: e.i, kind: "image", text: "", path: e.path, preview: e.path.split("/").pop() || "image" }
            : { i: e.i, kind: "text", text: e.text, path: null, preview: e.text });
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e).split("\n")[0];
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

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

  open(r, cx) {
    this.note = null;
    if (r.kind === "text") {
      cx.spawn(async (cx) => {
        const res = await exec("python3", ["-c", GET_SCRIPT, PATH, String(r.i)])
          .catch((e) => ({ code: 1, stderr: String(e), stdout: "" }));
        if (res.code !== 0) this.note = "Couldn't read that entry.";
        else this.copy(res.stdout, cx);
        cx.notify();
      });
      return;
    }
    cx.spawn(async (cx) => {
      const res = await exec("omarchy-clipboard-open", ["--history-index", String(r.i)])
        .catch((e) => ({ code: 1, stderr: String(e), stdout: "" }));
      if (res.code !== 0) this.note = "Couldn't open that image.";
      cx.notify();
    });
  }

  row(t, r, cx) {
    const first = r.kind === "text" ? r.text.split("\n")[0] : r.preview;
    const lines = r.kind === "text" ? r.text.split("\n").length : 0;
    return h_flex().id(`clip-${r.i}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7)
      .hover((s) => s.bg(t.hover)).cursor_pointer()
      .tooltip(r.kind === "text" ? `${r.text.slice(0, 500)}${r.text.length > 500 ? "…" : ""}\nClick to copy` : `${r.path}\nClick to open`)
      .on_click((_e, cx) => this.open(r, cx))
      .child(div().flex_1().min_w(0).truncate().text_size(size.row)
        .text_color(r.kind === "text" ? t.foreground : t.muted).child(first || " "))
      .when(r.kind === "image", (el) => el.child(div().flex_none().text_size(size.micro).text_color(t.ansi4).child("IMG")))
      .when(lines > 1, (el) => el.child(div().flex_none().text_size(size.micro).text_color(t.dim).child(`${lines} lines`)));
  }

  render(cx) {
    const t = theme();
    const list = body("clipboard-body").gap(1);
    if (this.error && !this.rows) {
      list.child(errorBox(t, "Couldn't read the clipboard history", this.error,
        [iconButton(t, "clipboard-retry", svg("mods/github/icons/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]));
    } else if (!this.rows) {
      list.child(loading(t, "Reading clipboard…"));
    } else {
      const shown = this.rows.filter((r) => matches(this.filter, r.preview, r.text)).slice(0, CAP);
      list
        .when(Boolean(this.note), (el) => el.child(div().px(8).py(2).text_size(11).text_color(t.blocked).child(this.note)))
        .when(this.rows.length === 0, (el) => el.child(empty(t, "Nothing copied yet.")))
        .when(this.rows.length > 0 && shown.length === 0, (el) => el.child(empty(t, "Nothing matches the filter.")))
        .children(shown.map((r) => this.row(t, r, cx)));
    }
    return v_flex().id("clipboard").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .child(head(t, {
        icon: "mods/clipboard/icon.svg",
        title: "Clipboard",
        aside: this.rows ? String(this.rows.length) : "",
        buttons: [
          iconButton(t, "clipboard-refresh", svg("mods/github/icons/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.busy),
        ],
      }))
      .when(Boolean(this.rows), (el) => el.child(searchField(t, this.search)))
      .child(list)
      .child(foot(t, this.rows ? `${this.rows.length} entries · Omarchy history` : "", this.copied));
  }
}
