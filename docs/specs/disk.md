# Spec: Disk

**Title:** Disk · **Panel id:** `disk` · **Folder:** `mods/disk/`

Where the space went: filesystems with bars, swap, the block-device tree,
btrfs layout, and a folder browser that drills into what really fills the disk.

## Files

`main.js`, `mod.json` (`{ "place": "none", "title": "Disk" }`), `icon.svg`,
`ui.js`.

## Data

Every 60 s while visible (and on refresh), one shell round:

```sh
df -B1 --output=source,fstype,size,used,avail,pcent,target
lsblk -J -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT,MODEL
btrfs filesystem usage /home
free -b; cat /proc/swaps
```

The folder browser is scanned on demand, one level at a time:

```sh
du -x -B1 -a -d 1 -- "$1"
find "$1" -mindepth 1 -maxdepth 1 -type d
```

with a 120 s timeout. Results are cached per folder for the session.

## Parsing rules

- Pseudo filesystems (tmpfs, devtmpfs, efivarfs, …) and `/run`, `/dev`, `/sys`,
  `/proc` are skipped; the same device mounted in several places (btrfs
  subvolumes) is shown once, at its shortest mount, with `+N` for the rest.
- The folder total is `du`'s last line for the folder itself; entries are the
  direct children only, folder-flag from `find`, sorted folders first then by
  size, capped at 400 entries.
- Sizes are bytes formatted as B/KB/MB/GB/TB.

## State

| Where | Key | Meaning |
|---|---|---|
| Memory | `cache[folder]` | `{ at, total, entries }` per scanned folder |
| Memory | `path` | The folder being browsed (starts at home) |

Nothing is persisted: the panel starts at home every time.

## Looks

- **Header**: target icon, "Disk", root usage %.
- **Filesystems**: per filesystem a block: mount, fstype, %, bar, `used /
  total`, `free · source · +N`.
- **Swap**: the same block for swap, with its devices.
- **Folders**: heading with `N items · total` and a rescan button; breadcrumb
  (`~ / Documents / …`, clickable segments); rows with a folder/file icon, the
  name, a proportional bar (not narrow), and the size.
- **Devices**: indented `lsblk` tree with size, fstype, mountpoint.
- **Btrfs**: device size, used, free, data/metadata ratios.

## Interactions

- Click a folder → browse it (cached, so it is instant on return).
- Click a file → copies its path.
- Click the breadcrumb → go up to that segment.
- Rescan button or the header refresh → re-run `du` for the current folder.

## Failure modes

- `du` fails or times out → the scan error is shown under the breadcrumb.
- Permission-denied children are silently skipped by `du` (`2>/dev/null`).
- btrfs details may need root: the section is simply omitted when the command
  prints nothing.

## Verification

Rendered with the real disk (475 GB btrfs, 74–75% used, `/boot`, 31 GB swap with
zram), the home listing (65 items · 413 GB) and the device tree. Fixed a render
error (`children()` given a single element) found in testing.
