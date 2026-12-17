# Contributing to Sloth Note

Thanks for helping. This project has a strict scope: it is a local-first prose
*linter* and *refactoring* tool. The AI never writes prose.

## Before you start

Read `AGENTS.md` (the working contract) and `openspec/changes/v1-foundation/`
(the v1 scope). If a change needs new product behaviour, update the spec first.

## Getting set up

```bash
pnpm install
pnpm tauri dev
```

Requirements: macOS 13+, Node 20+, pnpm 11, Rust stable, Xcode command line
tools.

## The checks a PR must pass

```bash
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
cd src-tauri && cargo fmt --check && cargo clippy -- -D warnings && cargo test
```

CI runs exactly these on macOS.

## Rules of the codebase

- No `any` in public APIs. Discriminated unions for IPC payloads and AI events.
- Rust owns SQLite, networking, and secrets. The webview never touches them.
- Parameterized SQL only; migrations are append-only and versioned.
- Keep feature code in its feature folder. No `utils/` dumping ground.
- Every behaviour change needs a test at the lowest useful level: Rust against a
  temp SQLite database, Vitest for validators and stores, a Markdown round-trip
  for serialization, recorded JSONL fixtures for AI parsing. Never call a live
  provider in CI.
- No new dependency without a stated reason and a license check (bundle size
  matters too).
- Bundle themes as one CSS file per palette in `src/app/themes/`; see
  `docs/themes.md`. Do not add a central theme registry or a follow-system option.
- Do not build v2 features: no sync, accounts, collaboration, plugins,
  attachments, or top tabs.

## AI changes

- The model emits JSONL only. Every line is validated; invalid lines are counted
  and dropped.
- Unknown block ids are rejected. Refactor plans must satisfy the coverage
  invariant: every block exactly once across outline and cuts.
- Kept block text must be byte-identical to the source. No exceptions.
- No silent retries. One retry at most, surfaced to the user.

## Privacy

No telemetry, analytics, crash reporting, or update pings. Network access only to
the configured provider. Never log page text, keys, or headers.

## Commits

One phase or one coherent chunk per commit. Describe what is verified, not just
what changed. Use conventional-ish prefixes (`feat(phase-n):`, `fix:`, `docs:`).

## Changelog and releases

- Record notable changes under `Unreleased` in `CHANGELOG.md`.
- At release, move those notes to a versioned, dated section and update the
  comparison links. Do not add later commits to an already-tagged version.
- Create or update GitHub release notes from the matching changelog section so
  the changelog and published releases stay in sync.

## License

MIT. By contributing you agree your work is licensed under it.
