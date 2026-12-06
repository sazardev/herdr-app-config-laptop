# Spec: Audio

**Title:** Audio · **Panel id:** `audio` · **Folder:** `mods/audio/`

The sound of this machine: the PipeWire output and its volume, every sink, the
apps playing, and cliamp (the terminal music player) when it runs.

## Files

`main.js`, `mod.json` (`{ "place": "none", "title": "Audio" }`), `icon.svg`,
`ui.js`.

## Data

One shell round every 5 s while visible:

```sh
wpctl get-volume @DEFAULT_AUDIO_SINK@
wpctl inspect @DEFAULT_AUDIO_SINK@ | grep node.description/node.name
wpctl status                                   # the Sinks: block
pactl list sink-inputs                          # per-app streams
cliamp status                                  # the player, if it runs
cliamp history                                 # recent tracks, if it doesn't
```

Commands run through `sh` and then the panel re-reads everything.

## State

None persisted; the slider value lives in the `SliderState` and is read back
from the system on every poll.

## Looks

- **Header**: speaker icon, "Audio", current volume.
- **Master**: sink name (shortened after the first `) `), live percentage,
  a native slider, and chips: Mute / −5 / +5.
- **Outputs**: every sink with its volume; the default has an accent dot.
- **Apps**: one row per sink input: state dot (playing / paused / muted), app
  name, − / volume / + (hidden when narrow), mute.
- **cliamp**: when running, its status lines and prev / play-pause / next;
  when not, an "Open cliamp" button (opens it in a terminal) and the last
  tracks from `cliamp history`.

## Interactions

- Drag the slider → on release, `wpctl set-volume @DEFAULT_AUDIO_SINK@ N%`.
- Mute → `wpctl set-mute … toggle`. ±5 → `wpctl set-volume … 5%±`.
- Click a sink → `wpctl set-default <id>`.
- App − / + → `pactl set-sink-input-volume <index> 5%±`; mute →
  `pactl set-sink-input-mute <index> toggle`.

## Failure modes

- PipeWire not running → error box with the command message.
- No apps → "Nothing is playing."
- A failed command shows its first line next to the buttons.

## Verification

Rendered with the real 4 sinks, the master volume and cliamp's history. No app
stream was playing during the test, so the per-app rows were only verified by
their empty state; the slider was verified rendering, not dragging.
