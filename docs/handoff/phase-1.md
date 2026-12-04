# Handoff — Phase 1 (Library, pages, tree)

Phase 1 is built and tested. One task stays open: the pointer-driven manual
smoke, because the agent cannot drive the mouse (no accessibility grant for
`osascript`). Everything else is checked in
`openspec/changes/v1-foundation/tasks.md`.

## Verified on 2026-12-05 (macOS 26.5, arm64)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `pnpm typecheck` | pass |
| Lint | `pnpm lint` | pass |
| Format | `pnpm format:check` | pass |
| Frontend tests | `pnpm test` | 40 passed (6 files) |
| Frontend build | `pnpm build` | 90.7 kB js / 19.8 kB css |
| Rust fmt + clippy | `cargo fmt --all -- --check`, `cargo clippy --all-targets -- -D warnings` | clean |
| Rust tests | `cargo test` | 52 passed |
| App runs | `pnpm tauri dev` | window rendered, `sloth:ready-ms=510` |
| Restart persistence | seeded library + relaunch | tree order, expanded node, most recent page restored |

Test coverage worth knowing about:

- `src-tauri/src/library/fractional.rs` — 500-iteration insertion tests at the
  front and middle of a sibling list prove keys never collide or invert.
- `src-tauri/tests/pages.rs` (18) — CRUD, rev conflicts, cycle rejection,
  MoveChildrenUp vs DeleteSubtree, restore fallback, purge cascade, duplicate
  subtree, FTS search incl. hostile queries, read-only writes, settings.
- `src-tauri/tests/transfer.rs` (8) — export tree/collisions/determinism,
  subtree export, import id rules, export→import round-trip.
- `src/pages/store.test.ts` (8) — debounce timing, expected-rev autosave,
  conflict recovery keeps local text, flush before page switch, delete clears
  the editor.
- `src/pages/tree.test.ts`, `src/lib/markdown.test.ts`,
  `src/lib/frontmatter.test.ts` — tree flattening/cycles, Markdown parsing,
  frontmatter edge cases.

## What was built

Backend (`src-tauri/src/`):

- `library/pages.rs` — `PageRepository`: create, get, list, children, rename,
  save (rev-gated), duplicate, move (before/after/inside), soft delete with an
  explicit strategy, restore, purge, trash, search, import.
- `library/fractional.rs` — position keys.
- `library/settings.rs` — key/value store (UI state today, prompt overrides later).
- `export/mod.rs` — Markdown tree export with frontmatter + `manifest.json`.
- `import_files.rs` — reads picked files/folders (Markdown parsing stays in TS).
- `config.rs` — app-config `config.json`: active + recent libraries.
- `state.rs` — lazy library open, remembered library, `library_state`/`library_open`.
- Read-only recovery: `PRAGMA quick_check` failure opens the DB read-only and
  every write path returns `AppError::ReadOnly`.

Frontend (`src/`):

- `app/Onboarding.tsx` — first-run explanation, default folder, folder picker,
  recent libraries, explicit confirmation before initialising a non-empty folder.
- `app/Workspace.tsx` — shell, keyboard shortcuts (`⌘N`, `⌘⇧N`, `⌘K`, `⌘S`,
  `⌘\`, `⌘⌥↑/↓/→/←`), delete dialog with strategy choice, flush on window close.
- `pages/Sidebar.tsx` — tree with expand/collapse, inline rename, row menu,
  Pragmatic Drag and Drop (nest/reorder with indicators), Trash panel,
  Import/Export buttons.
- `pages/PageView.tsx` — title + Markdown body, saved/dirty/saving/error
  indicator, conflict and recovery banners.
- `pages/QuickSwitcher.tsx` — `⌘K` with FTS results and keyboard navigation.
- `pages/store.ts` — the only place that talks to IPC for pages.

## Decisions taken this phase

1. **The editor is a Markdown textarea for now.** `markdownToDoc` in
   `src/lib/markdown.ts` produces `doc_json` (headings 1–3, paragraphs, lists,
   quote, fenced code, rule, hard breaks). Inline marks stay literal text.
   Phase 2 replaces this with Tiptap + `@tiptap/markdown`; delete this module
   then, not before.
2. **`markdown_cache` is what the textarea edits.** `doc_json` is derived.
   Phase 2 flips the authority: ProseMirror JSON becomes the editor state and
   the cache is serialized from it.
3. **Import parses Markdown in the frontend** (schema lives there) but Rust
   reads files (`read_import_files`). One page = one transaction, so a bad file
   never rolls back good ones.
4. **Export subtree:** `library_export(destination, pageId?)`. The row menu has
   "Export…" for one page and its descendants.
5. **Trash + purge:** `purge` deletes the row and everything cascading from it.
   A trashed child whose parent row vanished for external reasons restores at
   the root (defensive path, covered by a test).
6. **Prune-by-cascade is deliberate:** purging a subtree-deleted parent also
   purges its deleted descendants. That matches "empty the trash".
7. **`rust-version` bumped to 1.94** because `tauri-plugin-dialog` 2.9 requires
   it; local toolchain is 1.100.
8. **No auto-select was in the spec, but reopening the most recently edited page
   is:** `Workspace` selects it on mount when nothing is selected.

## Traps for Phase 2

- `PageRepository::duplicate` copies `doc_json` verbatim. Once block IDs exist,
  duplicate must re-id the copy (spec: "duplicate receives new block IDs").
  Today there are no block IDs, so this is silent.
- `save()` only checks `doc_json` is a JSON object. Phase 2 should tighten this
  to "matches the ProseMirror schema" — but keep schema validation in TS, as
  design §2 says.
- FTS body comes from `markdown_cache`. When Phase 2 serializes from ProseMirror,
  the string written to `pages_fts.body` changes; keep `index_page` the single
  write path.
- `store.flush()` writes title via `pageRename` and body via `pageSave`, in that
  order, in one debounce. Do not add a third write without extending the flush.
- The `⌘S` handler calls `flush()`; there is no separate "save now" path.
- Autosave uses a 500 ms `setTimeout` in `store.ts`, not an effect: do not
  convert it to `createEffect` without keeping the "one write in flight" rule.

## Still open in Phase 1

- **Manual smoke with a pointer:** create a nested tree, drag pages to nest and
  reorder, restart, confirm order/content, export, re-import. Needs a human.
- Sidebar width is fixed at 15 rem; the app-shell spec wants 220–360 px
  resizable. Deferred deliberately — it is UI polish, not a data path.
- `⌘[` / `⌘]` back-forward history is in the app-shell spec but not in the
  Phase 1 task list; not built.
- Theme switching (light/dark/system choice) is Phase 3's Settings surface;
  today the UI follows the system only.
