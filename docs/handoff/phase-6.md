# Handoff — Phase 6 (Refactor), partial

The plan validator, verbatim check, preview, apply, snapshot and cut pile are
built and tested. Six Phase 6 tasks are still open; they are listed explicitly
below. Do not treat Phase 6 as complete.

## Verified on 2026-12-05 (macOS 26.5, arm64)

| Check | Command | Result |
| --- | --- | --- |
| Rust tests | `cargo test` | 108 passed (2 cut tests) |
| Frontend tests | `pnpm test` | 71 passed (9 refactor) |
| Typecheck / lint / build | `pnpm typecheck && pnpm lint && pnpm build` | clean |
| Rust clippy / fmt | `cargo clippy --all-targets -- -D warnings` | clean |

Not yet verified in the running app: the Refactor panel has not been opened on
screen (no key to run a plan). It compiles, and its pure logic is tested.

## What was built

- `src-tauri/prompts/refactor.md` — the refactor prompt: outline/cuts/flags JSONL,
  coverage invariant, labels ≤ 6 words, no prose, no replacement text.
- `src/ai/refactor.ts` — payload (shared block collection with Review), plan
  validation (exactly one outline and one cuts line, known ids, coverage multiset
  equals the snapshot exactly once, label limits, level 2/3, role allow-list,
  flag cap, at least one kept block), `applyPlan` (outline order, provisional
  label headings, cuts collected), `verifyVerbatim` (text per block id).
- `src-tauri/src/library/cuts.rs` — cut storage: create/list/unresolved, restore
  marks `restored_at`, Markdown export of the pile.
- `commands/refactor.rs` — cuts create/list/restore/export; `version_create` now
  takes an optional `ai_apply` source.
- `src/ai/RefactorPanel.tsx` — run, line progress, errors/skipped lines, outline
  preview, flags, to-cut preview, Apply, cut pile with Restore and Export.
- `src/editor/labelSource.ts` + CSS — provisional label tint and left rule.
- `Editor.onReady` — `apply(docJson)` (one `setContent` transaction) and
  `insertBlock(blockJson)` for cut restores.
- `⌘⇧F` opens Refactor.

## Decisions taken this phase

1. **Verbatim check runs on the constructed document, not the source.** `applyPlan`
   clones source nodes; `verifyVerbatim` compares every kept block's text with the
   source by id and refuses to apply on any mismatch. Labels (no block id) are
   exempt, as design §9 requires.
2. **Snapshot before apply, cut rows after.** `version_create(..., "ai_apply")`
   runs first; a failure at any later step leaves the document untouched because
   nothing has been sent to the editor yet.
3. **Apply is one `setContent` transaction**, so ProseMirror history can undo it
   (not yet exercised by a test).
4. **Cut restore appends to the end of the page**, not to the original position;
   `original_position` is stored but not yet used to reinsert.
5. **Labels are stored as headings with `source: "ai"` and `provisional: true`**;
   the tint is CSS-only for now.

## Open Phase 6 tasks (with what is missing)

- **Label accept / reject / edit-becomes-user-text.** Attributes render and tint,
  but there are no actions to clear them or delete the label.
- **Undo after Apply, verified.** Works by construction; no test.
- **Flags in the gutter, click-to-scroll.** Flags appear only in the preview and
  are not persisted (`annotations.kind = 'flag'` path is unused).
- **Save-failure rollback** of the editor transaction.
- **Tests** for label accept/reject, undo, and rollback.
- **Manual smoke** (blocked on a provider key).

## Traps for the next phase

- `applyPlan` uses `structuredClone`, so nodes keep their block ids. If a label
  needs one later, give it a fresh id and keep it out of the coverage multiset.
- `cutsCreate` validates each block is JSON; `insertBlock` parses and inserts it.
  A malformed row is skipped silently in the editor but stays in the pile.
- `Editor.onReady` is called once per mount; `PageView` keeps the last api in a
  local variable. If the editor remounts, the old reference is stale.
- Flags should reuse the annotations table with `kind = 'flag'`; do not add a
  second table.

---

## Addendum: the open Phase 6 tasks are closed

Everything except the live-model manual smoke is now built and tested.

- **Labels**: `src/editor/labels.ts` lists provisional headings, accepts (clears
  `source`/`provisional`), rejects (deletes the heading) and edits (replaces the
  text and clears the marking). 7 Vitest tests, including undo.
- **Flags**: persisted with `flags_replace` (`kind = 'flag'`), validated against
  the four refactor roles, and rendered as role-coloured decorations. The panel
  lists them and jumps to the block. Comments are untouched by a flags pass.
- **Undo after Apply**: proven by test — apply, undo, compare JSON exactly.
- **Save-failure rollback**: `store.flush()` returns success; `PageView` restores
  the previous document when it fails, and the panel writes cut rows/flags only
  after the document is on disk.
- Tests: 83 frontend, 106 Rust; clippy/typecheck/lint/format/build clean.

Remaining in Phase 6: the manual smoke that needs a live provider key.
