#!/usr/bin/env bash
# Link this repo into the Herdr app home (~/.config/herdr-app) on a machine.
# Idempotent: safe to re-run. A timestamped backup of the previous home is
# kept next to it. Machine-local files (keys.json by default, runtime
# state, the Cloudflare token) are never replaced unless --keys is given.
#
#   scripts/link.sh [--keys] [--no-sync]
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
LIVE="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
KEYS=0 SYNC=1
for arg in "$@"; do
  case "$arg" in
    --keys) KEYS=1 ;;
    --no-sync) SYNC=0 ;;
    *) echo "unknown arg: $arg" >&2; exit 2 ;;
  esac
done

link() { # link TARGET LINKPATH
  mkdir -p "$(dirname "$2")"
  ln -sfn "$1" "$2"
  echo "link $2 -> $1"
}

if [ -d "$LIVE" ] && [ ! -L "$LIVE" ]; then
  BAK="$LIVE.bak-link-$(date +%Y%m%d-%H%M%S)"
  if command -v rsync >/dev/null; then
    rsync -a --exclude='*.sock' "$LIVE/" "$BAK/"
  else
    mkdir -p "$BAK"; cp -a "$LIVE"/. "$BAK"/ 2>/dev/null || true
  fi
  echo "backup: $BAK"
fi
mkdir -p "$LIVE/mods" "$LIVE/layouts" "$LIVE/themes"

link "$REPO/settings.json" "$LIVE/settings.json"
link "$REPO/layouts/omarchy.json" "$LIVE/layouts/omarchy.json"
link "$REPO/layouts/omarchy.svg" "$LIVE/layouts/omarchy.svg"
for t in omarchy omarchy-dark atom-one-dark win98; do
  link "$REPO/themes/$t.json" "$LIVE/themes/$t.json"
done
PERSONAL_MODS="appbar-settings audio cf-deploys clipboard cloudflare cmdhelp disk docker docker-pro
github git-panel icon-tabs omarchy-side palette-pro ports repo-health services sessions
tailscale top updates vitals ai-usage notes"
for m in $PERSONAL_MODS; do
  [ -d "$REPO/mods/$m" ] || { echo "skip missing mods/$m in repo" >&2; continue; }
  link "$REPO/mods/$m" "$LIVE/mods/$m"
done

if [ "$KEYS" = 1 ] || [ ! -e "$LIVE/keys.json" ]; then
  link "$REPO/keys.json" "$LIVE/keys.json"
else
  echo "keep: $LIVE/keys.json (pass --keys to link the repo's)"
fi

if [ -d "$REPO/.git" ]; then
  grep -qx 'cloudflare.json' "$REPO/.git/info/exclude" 2>/dev/null \
    || echo 'cloudflare.json' >> "$REPO/.git/info/exclude"
fi

if [ "$SYNC" = 1 ] && [ -f "$REPO/scripts/herdr-omarchy-sync.service" ]; then
  SVC="$HOME/.config/systemd/user/herdr-omarchy-sync.service"
  mkdir -p "$(dirname "$SVC")"
  cp "$REPO/scripts/herdr-omarchy-sync.service" "$SVC"
  if systemctl --user daemon-reload 2>/dev/null; then
    systemctl --user enable --now herdr-omarchy-sync.service 2>/dev/null \
      && echo "enabled: herdr-omarchy-sync.service" \
      || echo "warn: could not enable herdr-omarchy-sync.service" >&2
  else
    echo "warn: systemctl --user unavailable; service file installed at $SVC" >&2
  fi
fi

echo "done. Start herdr-app (layout omarchy, theme omarchy-dark)."
