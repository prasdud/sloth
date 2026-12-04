# Handoff — Phase 5 (Review)

Review is built end to end except a live-model pass, which needs a provider key.

## Verified on 2026-12-05 (macOS 26.5, arm64)

| Check | Command | Result |
| --- | --- | --- |
| Rust tests | `cargo test` | 101 passed (4 annotation tests) |
| Frontend tests | `pnpm test` | 62 passed (12 review) |
| Typecheck / lint / build | `pnpm typecheck && pnpm lint && pnpm build` | clean |
| Rust clippy / fmt | `cargo clippy --all-targets -- -D warnings` | clean |
| Panel renders | `pnpm tauri dev` | Review column: comment card, role badge, quote, Resolve/Dismiss, orphan section |
| No mutation | Rust test | `rev`, `doc_json`, `markdown_cache` unchanged after a review pass |

## What was built

- `src-tauri/prompts/review.md` — the real prompt: four roles, JSONL-only output,
  exact quotes, 12 comments per 1000 words / hard 60, no structural advice.
- `src-tauri/src/library/annotations.rs` — `AnnotationRepository`:
  `list`, `replace_comments` (deletes only open comments; resolved/dismissed
  history survives), `set_status`; validates role, 1–160 char single-line reason.
- `src/ai/review.ts` — payload (leaf text blocks only), 15k-word cap, incremental
  JSONL parsing with a remainder buffer, full contract validation, orphan lookup.
- `src/ai/ReviewPanel.tsx` — run/re-run (confirm before replacing), received-line
  progress, skipped count, role badges, quotes, Resolve/Dismiss, orphan section.
- `src/editor/commentHighlights.ts` — decoration-only block highlighting.
- `⌘⇧R` opens the panel.

## Decisions taken this phase

1. **Comments are validated before anything is shown.** A line that fails the
   contract is counted and skipped, never rendered. This is why the panel shows
   cards only after the pass finishes.
2. **An inexact quote keeps the comment but clears the quote** (`unanchored`),
   per design §8, rather than rejecting it.
3. **Resolved/dismissed comments are history.** Only `status = 'open'` rows are
   replaced by a new pass.
4. **Highlighting is a decoration transaction**, never a document change, so a
   review cannot affect `rev`, undo, or export.
5. **Cards live in a right-hand column, not the page margin.** Anchoring is by
   `blockId` + quote; a block that vanished produces an orphan card instead of a
   silently lost comment. True margin positioning is deferred.

## Traps for Phase 6 (Refactor)

- `review.ts` shows the pattern to copy: pure payload/validator modules with
  fixture tests, and a panel that persists only after validation.
- Annotation rows have a `kind` column (`comment`/`flag`); Refactor flags should
  use `kind = 'flag'`, not a second table.
- `replace_comments` is comment-specific (it deletes `kind = 'comment'`); add a
  flag path rather than overloading it.
- The 15k-word cap is applied in `buildReviewPayload`; Refactor needs the same
  cap, ideally by sharing one helper.

## Still open in Phase 5

- **Live review smoke** (blocked on the user): run Review on a real 2,000-word
  page, confirm comments point at the right text and `rev` is unchanged.
- Comments are not re-anchored by quote search when a block's text changes; the
  block id is the anchor. A future pass could re-find the quote.
