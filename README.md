# Sloth Note

A local-first macOS writing app for people who think by rambling.

Dump unstructured thoughts onto a page, then explicitly ask for editorial help.
Sloth Note never rewrites your prose:

- **Review** adds margin comments anchored to your own words.
- **Refactor** reorders, groups, and cuts *your* blocks into a proposed outline,
  with the cut material kept in a separate pile.

Every word in the document stays yours. Notes live in a local SQLite library and
export to Markdown at any time. Bring your own DeepSeek key; there are no
accounts and no telemetry.

## Status

Early. Phase 0 (foundation) is in place: the Tauri shell, the SQLite library
with its schema, the typed IPC boundary, and CI. Pages and the editor arrive in
the next phases; see `openspec/changes/v1-foundation/tasks.md`.

## Requirements

- macOS 13 or newer
- Node 20+ and pnpm 11
- Rust stable
- Xcode command line tools

## Development

```bash
pnpm install
pnpm tauri dev
```

The first launch creates a library at `~/Documents/Sloth Note/` containing
`sloth-note.db` and `backups/`. Point it somewhere else during development:

```bash
SLOTH_LIBRARY_DIR=./local-libraries/dev pnpm tauri dev
```

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm test
cd src-tauri && cargo fmt --check && cargo clippy -- -D warnings && cargo test
```

## Licence

MIT. See `LICENSE`.
