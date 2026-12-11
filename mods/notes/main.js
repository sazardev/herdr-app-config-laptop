// Notes: capture a thought in one line (Enter saves a timestamped .md
// under ~/Notes/herdr/), then click a past capture to open it in your
// editor, or right-click to copy its text. Manual refresh only.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { exec, theme, checking, readTextFile, writeTextFile, home } from "herdr";
import { head, iconButton, empty, loading, errorBox, body, foot, size } from "./ui.js";

const DIR = `${home()}/Notes/herdr`;
const SCRIPT = `d="$HOME/Notes/herdr"; mkdir -p "$d"; for f in $(ls -t "$d"/*.md 2>/dev/null | head -30); do printf '%s\t' "$(basename "$f")"; head -n 1 "$f"; done`;

const pad = (n) => String(n).padStart(2, "0");
function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}
const whenOf = (file) => {
  const m = /^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})/.exec(file);
  return m ? `${m[1]} ${m[2]}:${m[3]}` : "";
};

export default class Notes extends View {
  init(_props, cx) {
    this.rows = null;
    this.error = null;
    this.busy = false;
    this.note = null;
    this.copied = null;
    this.capture = InputState.new({ placeholder: "Capture a note, Enter saves…" });
    this.capture.on("submit", (_e, cx) => this.save(cx));
    if (checking()) return;
    this.load(cx);
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", SCRIPT]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || "ls failed").trim().split("\n")[0]);
        this.rows = r.stdout.split("\n").filter(Boolean).map((line) => {
          const [file, ...rest] = line.split("\t");
          return { file, title: rest.join("\t").trim() || file.replace(/\.md$/, "") };
        });
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  save(cx) {
    const text = this.capture.value().trim();
    if (!text || this.busy) return;
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(`${DIR}/${stamp()}.md`, `${text}\n`, null);
        this.capture.set_value("");
        this.copied = "Saved";
        cx.timer.after(1200, (cx) => {
          if (this.copied !== "Saved") return;
          this.copied = null;
          cx.notify();
        });
      } catch (e) {
        this.note = `Couldn't save: ${String(e?.message ?? e).split("\n")[0]}`;
      }
      cx.notify();
      this.load(cx);
    });
  }

  open(r, cx) {
    this.note = null;
    cx.spawn(async (cx) => {
      const res = await exec("xdg-open", [`${DIR}/${r.file}`]).catch((e) => ({ code: 1, stderr: String(e), stdout: "" }));
      if (res.code !== 0) this.note = "Couldn't open the note.";
      cx.notify();
    });
  }

  copy(r, cx) {
    cx.spawn(async (cx) => {
      const text = await readTextFile(`${DIR}/${r.file}`);
      if (text === null) {
        this.note = "Couldn't read the note.";
      } else {
        cx.write_to_clipboard(text.trim());
        this.copied = "Copied";
        cx.timer.after(1200, (cx) => {
          if (this.copied !== "Copied") return;
          this.copied = null;
          cx.notify();
        });
      }
      cx.notify();
    });
  }

  row(t, r, cx) {
    return h_flex().id(`note-${r.file}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7)
      .hover((s) => s.bg(t.hover)).cursor_pointer()
      .tooltip(`${r.title}\nClick to open · right-click to copy`)
      .on_click((_e, cx) => this.open(r, cx))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.copy(r, cx);
      })
      .child(div().flex_1().min_w(0).truncate().text_size(size.row).child(r.title))
      .child(div().flex_none().text_size(size.micro).text_color(t.dim).child(whenOf(r.file)));
  }

  render(cx) {
    const t = theme();
    const list = body("notes-body").gap(1);
    if (this.error && !this.rows) {
      list.child(errorBox(t, "Couldn't read the notes", this.error,
        [iconButton(t, "notes-retry", svg("mods/github/icons/refresh.svg").size(12), "Try again", (_e, cx) => this.load(cx))]));
    } else if (!this.rows) {
      list.child(loading(t, "Reading notes…"));
    } else {
      list
        .when(Boolean(this.note), (el) => el.child(div().px(8).py(2).text_size(11).text_color(t.blocked).child(this.note)))
        .when(this.rows.length === 0, (el) => el.child(empty(t, "No notes yet. Capture the first one above.")))
        .children(this.rows.map((r) => this.row(t, r, cx)));
    }
    return v_flex().id("notes").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .child(head(t, {
        icon: "mods/notes/icon.svg",
        title: "Notes",
        aside: this.rows ? String(this.rows.length) : "",
        buttons: [
          iconButton(t, "notes-refresh", svg("mods/github/icons/refresh.svg").size(13), "Refresh", (_e, cx) => this.load(cx), this.busy),
        ],
      }))
      .child(h_flex().h(36).flex_none().px(8).items_center()
        .child(Input.new(this.capture).flex_1().h(28).px(8).gap(5).items_center().rounded(6)
          .bg(t.hover).text_size(size.second).text_color(t.foreground)))
      .child(list)
      .child(foot(t, this.rows ? `${DIR.replace(home(), "~")} · newest first` : "", this.copied));
  }
}
