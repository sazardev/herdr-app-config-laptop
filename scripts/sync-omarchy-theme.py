#!/usr/bin/env python3
"""Generate Herdr themes from the Omarchy Mecha Green colors.toml files.

The Herdr themes omarchy-dark.json / omarchy.json are derived from the
Omarchy themes mecha-green (dark) and mecha-green-light (light), which
live in ~/.config/omarchy/themes/. This script is the recipe: run it
after changing those palettes and the Herdr themes follow.

    python3 scripts/sync-omarchy-theme.py

Path overrides: --dark-colors PATH --light-colors PATH
"""

import argparse
import json
import pathlib
import tomllib

HOME = pathlib.Path.home()
REPO = pathlib.Path(__file__).resolve().parent.parent


def rgb(hex_color):
    h = hex_color.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def hexof(r, g, b):
    return "#%02x%02x%02x" % (round(r), round(g), round(b))


def mix(a, b, t):
    """Mix hex a toward hex b by t (0 = a, 1 = b)."""
    ca, cb = rgb(a), rgb(b)
    return hexof(*(x + (y - x) * t for x, y in zip(ca, cb)))


def theme(tok):
    mode = tok.get("mode", "dark")
    bg, fg = tok["background"], tok["foreground"]
    accent, muted = tok["accent"], tok["muted"]
    border = mix(bg, fg, 0.22 if mode == "dark" else 0.20)
    on_accent = bg if mode == "dark" else tok["lighter_background"]
    ansi = [
        border if mode == "dark" else fg,
        tok["red"],
        tok["green"],
        tok["yellow"],
        tok["blue"],
        tok["magenta"],
        tok["cyan"],
        tok["light_foreground"],
        muted if mode == "dark" else mix(tok["light_foreground"], bg, 0.34),
        tok["bright_red"],
        tok["bright_green"],
        tok["bright_yellow"],
        tok["bright_blue"],
        tok["bright_magenta"],
        tok["bright_cyan"],
        tok["bright_foreground"],
    ]
    surface = mix(bg, tok["lighter_background"], 0.45)
    colors = {
        "background": bg,
        "foreground": fg,
        "terminal_foreground": fg,
        "canvas": tok["dark_background"],
        "chrome": mix(bg, fg, 0.02 if mode == "dark" else 0.09),
        "surface": surface,
        "popover": surface,
        "raised": tok["lighter_background"],
        "hover": mix(bg, fg, 0.045),
        "selected": mix(accent, bg, 0.86),
        "border": border,
        "input": mix(bg, fg, 0.38 if mode == "dark" else 0.40),
        "muted": muted,
        "dim": mix(muted, fg, 0.34) if mode == "dark" else mix(muted, bg, 0.30),
        "accent": accent,
        "accent_foreground": on_accent,
        "solid": accent,
        "solid_foreground": on_accent,
        "selection": tok["selection"],
        "cursor": accent,
        "ring": accent,
        "working": tok["yellow"],
        "blocked": tok["red"],
        "done": tok["bright_blue"] if mode == "dark" else tok["blue"],
        "idle": muted,
        "unknown": muted,
    }
    return {
        "background": bg,
        "foreground": fg,
        "selection": tok["selection"],
        "cursor": accent,
        "ansi": ansi,
        "colors": colors,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--dark-colors", default=HOME / ".config/omarchy/themes/mecha-green/colors.toml"
    )
    ap.add_argument(
        "--light-colors",
        default=HOME / ".config/omarchy/themes/mecha-green-light/colors.toml",
    )
    args = ap.parse_args()

    for src, dst in (
        (args.dark_colors, REPO / "themes/omarchy-dark.json"),
        (args.light_colors, REPO / "themes/omarchy.json"),
    ):
        tok = tomllib.loads(pathlib.Path(src).read_text())
        out = theme(tok)
        dst.write_text(json.dumps(out, indent=2) + "\n")
        print(f"{src} -> {dst}")


if __name__ == "__main__":
    main()
