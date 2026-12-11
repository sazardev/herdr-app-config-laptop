#!/usr/bin/env bash
# Verify this repo end to end: JSON validity, shared ui.js copies kept
# byte-identical, every mod loads (herdr-app check), and every svg asset
# referenced from a mod exists under the app home. Exits non-zero on any
# failure. Run before committing:
#
#   scripts/check-all.sh
set -uo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
FAIL=0
ok()   { echo "ok   $1"; }
bad()  { echo "FAIL $1"; FAIL=1; }

echo "== JSON =="
for f in "$REPO"/settings.json "$REPO"/keys.json "$REPO"/layouts/*.json \
         "$REPO"/themes/*.json "$REPO"/mods/*/mod.json; do
  python3 -m json.tool "$f" >/dev/null 2>&1 && ok "$f" || bad "$f"
done

echo "== shared ui.js copies =="
mapfile -t HASHES < <(md5sum "$REPO"/mods/cloudflare/ui.js "$REPO"/mods/cf-deploys/ui.js \
  "$REPO"/mods/ports/ui.js "$REPO"/mods/repo-health/ui.js "$REPO"/mods/docker-pro/ui.js \
  "$REPO"/mods/audio/ui.js "$REPO"/mods/tailscale/ui.js "$REPO"/mods/disk/ui.js \
  "$REPO"/mods/sessions/ui.js "$REPO"/mods/vitals/ui.js "$REPO"/mods/top/ui.js \
  "$REPO"/mods/services/ui.js "$REPO"/mods/updates/ui.js "$REPO"/mods/clipboard/ui.js \
  "$REPO"/mods/notes/ui.js "$REPO"/mods/ai-usage/ui.js "$REPO"/mods/cmdhelp/ui.js 2>/dev/null | awk '{print $1}' | sort -u)
if [ "${#HASHES[@]}" -eq 1 ]; then ok "ui.js identical (${HASHES[0]})"; else bad "ui.js copies diverge: ${HASHES[*]}"; fi

echo "== mods load (herdr-app check) =="
if [ -d "$HOME/.config/herdr-app" ]; then
  cd "$HOME/.config/herdr-app"
else
  export HERDR_APP_HOME="$REPO"
  cd "$REPO"
fi
if command -v herdr-app >/dev/null; then
  ROOT="$(pwd)"
  for d in "$REPO"/mods/*/; do
    name="$(basename "$d")"
    case "$name" in *-edited) continue ;; esac
    [ -f "$d/main.js" ] || continue
    if herdr-app check "$ROOT/mods/$name" >/dev/null 2>&1; then
      ok "mods/$name"
    else
      bad "mods/$name"
    fi
  done
else
  echo "warn: herdr-app not in PATH, skipping mod checks" >&2
fi

echo "== svg assets referenced by mods exist =="
APPHOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
python3 - "$REPO" "$APPHOME" <<'PYEOF' || FAIL=1
import pathlib, re, sys
repo, home = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
paths = set()
for f in repo.glob("mods/**/*.js"):
    if "-edited" in str(f):
        continue
    for m in re.finditer(r'svg\("(mods/[^"]+\.svg)"\)', f.read_text()):
        paths.add(m.group(1))
missing = [p for p in sorted(paths) if not (home / p).exists()]
for p in missing:
    print(f"FAIL missing asset {p}")
print(f"ok   {len(paths)} svg references resolve" if not missing else f"{len(missing)} missing")
sys.exit(1 if missing else 0)
PYEOF

if [ "$FAIL" = 0 ]; then echo "ALL CHECKS PASSED"; else echo "CHECKS FAILED" >&2; fi
exit "$FAIL"
