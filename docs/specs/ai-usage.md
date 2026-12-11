# Spec: AI usage

**Title:** AI usage · **Panel id:** `ai-usage` · **Folder:** `mods/ai-usage/`

Plan limits for the coding agents: Claude's rolling 5-hour and 7-day
windows with bars and reset countdowns. Codex, OpenCode (Go) and Grok
have no local cache yet and say so in place.

## Data

Reads `~/.cache/herdr-claude-limits.json` (written by the Claude Code
statusLine cache from my-herdr-setup: `five_hour` / `seven_day` with
`used_percentage` and `resets_at`). Re-read every 30 s while shown;
unchanged content skips the redraw.

## Looks

Shared `ui.js`: section with `tone()` bars, `metric()` lines
(`% · resets in 2h 14m`), footer with cache age. Header aside carries
the 5-hour percentage.
