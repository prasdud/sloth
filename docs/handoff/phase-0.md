# Handoff — Phase 0 (Foundation)

Written before compacting at the end of Phase 0. Read this plus `AGENTS.md` and
`openspec/changes/v1-foundation/` before starting Phase 1.

## Where things stand

Phase 0 is complete: the app launches, creates a library, and every check is
green. No product features yet.

Verified on 2026-12-04, macOS 26.5 (arm64):

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `pnpm typecheck` | pass |
| Lint | `pnpm lint` | pass |
| Format | `pnpm format:check` | pass |
| Frontend tests | `pnpm test` | 10 passed |
| Frontend build | `pnpm build` | pass |
| Rust fmt | `cargo fmt --all -- --check` | pass |
| Rust clippy | `cargo clippy --all-targets -- -D warnings` | pass |
| Rust tests | `cargo test` | 11 passed |
| App launches | `pnpm tauri dev` | window rendered, `sloth:ready-ms=893` |
| Fresh library | `SLOTH_LIBRARY_DIR=/tmp/sloth-dev-lib` | `sloth-note.db`, `backups/`, schema v1, WAL |
| Perf baseline | `pnpm perf:baseline` | cold start 159–659 ms, idle RSS 103–117 MB |

## Decisions taken this phase (not in the specs)

1. **Toolchain versions.** `typescript@5.9.3` and `eslint@10.16.0` are pinned
   deliberately: `typescript-eslint@8.74` supports TS `<6.1`, and TS 7 is the
   native rewrite that the lint stack does not accept yet. `solid-js@1.9.20`
   rather than 2.0 because `vite-plugin-solid@2.11` peers on `^1.7.2`.
   Cargo dependencies use caret ranges with `Cargo.lock` committed.
2. **`SLOTH_LIBRARY_DIR`** overrides the library location (env read in
   `library::default_library_dir`). Used by tests, the perf script, and
   development so smoke runs never write to `~/Documents`. This is the seam
   Phase 1's library picker will replace/extend.
3. **Unresolved library is not fatal.** `AppState` stores the failure and
   `library_health` returns it, so the window still opens. Phase 7 turns this
   into the documented safe mode.
4. **Cold-start hook.** `lib.rs` prints `sloth:ready-ms=<n>` on
   `RunEvent::Ready`; `scripts/perf-baseline.sh` reads it. Do not remove it —
   the perf gate in Phase 7 depends on it.
5. **`prompts` module is `pub`** purely so `include_str!` defaults are reachable
   from tests later. Phase 5/6 consume them properly.
6. **Icons** were generated from `assets/icon-source.png` with `pnpm tauri icon`
   (android/ios sets deleted; macOS only in v1). Replace the art in Phase 7.

## Layout as built

```
src/
  app/        App.tsx shell, app.css (Tailwind v4 + tokens)
  lib/        ipc.ts (typed wrappers), errors.ts (redaction/normalisation)
src-tauri/
  src/commands/  app.rs (app_info), library.rs (library_health)
  src/db/        mod.rs (connection), migrations.rs (runner + embedded SQL)
  src/library/   paths, Library::open, health
  src/state.rs   AppState, lazy library open
  src/ipc.rs     serde DTOs (camelCase on the wire)
  src/error.rs   AppError -> { code, message } over IPC
  migrations/001_initial.sql
  prompts/       review.md, refactor.md (placeholders)
docs/perf.md     baselines + how to measure
```

Feature folders (`src/pages`, `src/editor`, `src/ai`, `src/settings`,
`src-tauri/src/ai`, `export`, `security`) are created by the phase that first
fills them, per `AGENTS.md` §5. Do not create empty dirs.

## Getting started (what Phase 1 needs)

- `src-tauri/src/db/` has no repository layer yet; `Database` only exposes
  migration state and pragmas. Add `PageRepository` there (or under
  `src-tauri/src/library/pages.rs`) and give `Database` an internal
  `with_conn`/transaction helper instead of adding one-off locks.
- `uuid` (v7) is **not** a dependency yet — Phase 1 needs it for page IDs and
  Phase 2 for block IDs. Add it once, with the `v7` feature.
- Fractional indexing is not implemented. `position TEXT NOT NULL` is ready for
  strings like `a0`, `a0V`, `a1`.
- FTS: `pages_fts` exists but nothing writes to it. Soft delete must remove rows
  and undelete must restore them (design §3).
- Autosave/`rev` semantics are specified in design §6 and tested nowhere yet.
- The frontend has no router, no store, no page list. `src/app/App.tsx` is the
  only screen; the sidebar empty state is the hook point.

## Traps

- Migration files must stay DDL-only. `PRAGMA journal_mode` cannot change inside
  a transaction, and every migration runs in one; pragmas live in
  `db::prepare`.
- Never edit `schema_migrations` by hand or re-run 001 — append `002_*.sql` and
  add it to `MIGRATIONS` in `db/migrations.rs`.
- `AppError::Database` carries driver text only. Do not format query parameters
  into error strings; Phase 5 onwards must keep page text out of logs.
- `pnpm dev` runs on a fixed port 1420 with `strictPort`. Killing `tauri dev`
  sometimes leaves vite behind: `lsof -ti:1420 | xargs kill`.
- Do not run two `cargo` builds against `src-tauri` at once; the release build
  and `cargo test` share `target/`.

## Not done in Phase 0 (intentionally)

- Keystroke p95 and "open a 5k-word page" baselines: no editor until Phase 2.
  Recorded as deferred in `docs/perf.md`.
- `tauri build`/DMG: icons and signing are Phase 7. CI runs `pnpm build` plus
  `cargo clippy`/`cargo test` as the build smoke.
- CI has not run on GitHub yet (no push). The workflow file mirrors the local
  command sequence exactly.
