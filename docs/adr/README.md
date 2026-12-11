# Architecture decision records

Short records of the decisions behind this setup. Each one: context,
decision, consequences. Add a new numbered file when a decision changes; do
not rewrite old ones (mark them superseded instead).

| # | Title | Status |
|---|---|---|
| [0001](0001-panel-mods-in-the-right-sidebar.md) | Panel mods live in the right sidebar stack | Superseded by 0010 |
| [0010](0010-panel-mods-are-panes.md) | Panel mods are panes of the tab | Accepted |
| [0002](0002-shared-ui-kit-copied-per-mod.md) | One shared UI kit, copied into each mod | Accepted |
| [0003](0003-cloudflare-read-only-token.md) | Cloudflare access through a read-only API token | Accepted |
| [0004](0004-cloudflare-mods-are-read-only.md) | Cloudflare mods are read-only | Accepted |
| [0005](0005-two-click-confirmation.md) | Two-click confirmation for destructive actions | Accepted |
| [0006](0006-one-shell-round-per-refresh.md) | One shell round per refresh, gated by visibility | Accepted |
| [0007](0007-mod-state-in-localstorage.md) | Preferences in localStorage, cross-mod state in shared() | Accepted |
| [0008](0008-secrets-out-of-git.md) | Secrets stay out of git via `.git/info/exclude` | Accepted |
| [0009](0009-versioning-from-v0-1-0.md) | Versioning from v0.1.0 with a VERSION file and tags | Accepted |
