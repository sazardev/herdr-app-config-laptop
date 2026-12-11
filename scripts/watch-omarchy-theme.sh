#!/usr/bin/env bash
# Watch the Omarchy theme and keep Herdr in step: when the current
# Omarchy theme (name or palette) changes, regenerate the Herdr themes
# and re-apply the matching one. Runs as a systemd user service
# (scripts/herdr-omarchy-sync.service, installed by scripts/link.sh).
# Polls every 2 s; hashing two small files is cheap.
set -uo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/herdr-app"
STATE="$STATE_DIR/omarchy-sync.state"
CURRENT="$HOME/.local/state/omarchy/current"
mkdir -p "$STATE_DIR"

fingerprint() {
  { cat "$CURRENT/theme.name" 2>/dev/null;
    md5sum "$CURRENT/theme/colors.toml" 2>/dev/null | awk '{print $1}'; } | md5sum | awk '{print $1}'
}

sync_theme() {
  echo "[omarchy-sync] $(date '+%H:%M:%S') syncing Herdr theme"
  python3 "$REPO/scripts/sync-omarchy-theme.py" >/dev/null 2>&1 \
    || echo "[omarchy-sync] theme generation failed" >&2
  local mode theme
  mode="$(grep -E '^mode' "$CURRENT/theme/colors.toml" 2>/dev/null | awk -F'"' '{print $2}')"
  theme="omarchy-dark"; [ "$mode" = "light" ] && theme="omarchy"
  if herdr-app status >/dev/null 2>&1; then
    herdr-app do app.theme --name "$theme" >/dev/null 2>&1 \
      && echo "[omarchy-sync] applied $theme"
  fi
}

LAST="$(fingerprint)"
sync_theme
echo "$LAST" > "$STATE"
echo "[omarchy-sync] watching $CURRENT (fingerprint $LAST)"
while true; do
  sleep 2
  NOW="$(fingerprint)"
  if [ "$NOW" != "$LAST" ]; then
    LAST="$NOW"
    echo "$LAST" > "$STATE"
    sync_theme
  fi
done
