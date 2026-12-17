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

Pre-release. The v1 foundation is built: library and page tree, Tiptap editor
with persistent block IDs, DeepSeek BYOK provider, version history, Review,
Refactor with a cut pile, and backups. Signing/notarization and the Homebrew cask
are the remaining release steps; see `openspec/changes/v1-foundation/tasks.md`
and `docs/handoff/README.md`.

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

## Privacy

No accounts, no telemetry, no analytics, no crash reporting. The only network
traffic is to the provider you configure. Your API key lives in the macOS
Keychain; your notes live in a folder you own. See `SECURITY.md`.

## Documentation

- `CHANGELOG.md` — notable changes and the source for GitHub release notes.
- `docs/user-guide.md` — install, BYOK, Review vs Refactor, history, backups.
- `docs/themes.md` — the one-file theme contract and adding a bundled theme.
- `AGENTS.md` — the engineering contract and scope.
- `SECURITY.md` — threat model and dependency licence audit.

## Contributing

See `CONTRIBUTING.md`.

## Licence

MIT. See `LICENSE`.
