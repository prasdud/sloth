# Handoff — Phase 4 (Versioning and history)

Snapshots, retention, restore, and the history panel are in. `ai_apply`
snapshots are the one source still unwired, because Apply itself is Phase 6.

## Verified on 2026-12-05 (macOS 26.5, arm64)

| Check | Command | Result |
| --- | --- | --- |
| Rust tests | `cargo test` | 97 passed (12 version tests) |
| Rust fmt / clippy | `cargo fmt --all -- --check`, `cargo clippy --all-targets -- -D warnings` | clean |
| Frontend | `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | 50 tests, clean |
| History panel | `pnpm tauri dev` | list renders with source badges, timestamps, sizes, Save version |
| Crash recovery | kill + relaunch dev app | document and latest autosave survived |
| Migration | `002_version_markdown.sql` | applied on open, schema version 2 |

## What was built

- `migrations/002_version_markdown.sql` — `page_versions.markdown_cache`, so a
  restore restores the Markdown rendering too (no re-serialization needed).
- `library/versions.rs` — `VersionRepository`:
  - `create(source)` with source allow-list, `create_at` for deterministic tests;
  - `list` newest first, `get`;
  - `autosave_due` (≥ 1 hour since the last autosave);
  - `restore` (snapshot current as `restore`, then apply as a new revision);
  - `prune` + `prune_all`: 90 days for explicit sources, newest autosave per day
    for 90 days, hourly autosaves for 7 days, 200-version cap, 50 MB cap,
    autosaves pruned first;
  - `diff_with_current`: block-id set difference → added/removed counts.
- `pages.rs` hooks: every successful save checks `autosave_due` and snapshots
  outside the write transaction; import records an `import` version.
- `commands/versions.rs` + IPC DTOs: list/get/create/restore/diff.
- `pages/HistoryPanel.tsx` — source badge, localized timestamp, size, Markdown
  preview, block diff summary, Restore, "Save version".
- `store.reload()` + `Editor.reloadToken` — restoring forces the editor to
  reload the document without remounting the page.

## Decisions taken this phase

1. **Autosave snapshots are written after the save transaction commits.** A
   retention failure must never roll back the user's document. The trade-off is
   that a version can be missing if the process dies between the two writes; the
   document is still safe.
2. **Versions store Markdown.** Re-serializing on restore would require an
   editor for a version the user may never open, and could drift if the
   serializer changes.
3. **Restore is apply-as-new-revision**, never a mutation of the stored version:
   rev bumps, a `restore` snapshot holds the pre-restore state, and a stale
   editor gets `Conflict` (tested).
4. **Pruning runs on launch and after every snapshot** (`create` calls `prune`).
   Volume pruning only touches `autosave` rows.
5. **Diff is block sets, not text.** v1 promises an added/removed summary; block
   ids survive edits, which makes them the right key. Documents without block ids
   (pre-Phase-2 imports) report 0/0 rather than guessing.
6. **Reload uses a token prop**, not a remount, because remounting the editor
   loses scroll and focus.

## Traps for Phase 5 (Review)

- Review must not create versions. Only `save`, import, restore, and (later)
  `ai_apply` snapshot. If Review touches `doc_json` at all, that is a bug.
- The autosave hook runs on *every* save; do not add a second snapshot call at
  the command layer or a page will get two versions per save.
- `version_restore` returns a full `Page`; the frontend calls
  `store.reload()`, which re-reads both the document and the Markdown cache.
- `Editor.reloadToken` is compared to a local `lastReloadToken`; if you add
  another path that changes `docJson` without a page change, extend that effect
  or the editor will show stale content.

## Still open in Phase 4

- **Manual smoke** (click-through): save version → edit → restore → undo the
  restore, confirming both versions exist. Restore/snapshot/rev behavior is
  covered by tests; the pointer pass is not.
- `ai_apply` snapshots arrive with Phase 6 Apply.
