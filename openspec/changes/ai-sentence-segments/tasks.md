# ai-sentence-segments — Tasks

Legend: `- [ ]` not started · `- [x]` done.

---

## Phase 1 — Segment derivation

- [ ] Add `src/ai/segments.ts`: deterministic top-level block units, paragraph
      sentence slicing with inline-content ranges, bounded fallback for
      unpunctuated runs.
- [ ] Tests: segments partition paragraph text exactly; punctuation, ellipses,
      hard breaks, Unicode, emoji, and overlong unpunctuated runs; atomic blocks
      stay whole; empty blocks handled.
- [ ] Update `src/ai/preconditions.ts` to require ≥ 2 derived units for
      Refactor instead of ≥ 2 blocks; tests.

## Phase 2 — Review span anchoring

- [ ] Resolve `quote` to a character range with `prefix`/`suffix`
      disambiguation; compute prefix/suffix when saving comments.
- [ ] Replace block-level review highlight with exact range decorations;
      support multiple comments per block; click card scrolls to its span.
- [ ] Show unresolved quotes as unanchored without highlighting the block;
      keep orphaned comments visible.
- [ ] Tests for anchoring, duplicate quotes, edits, missing quotes, and
      clicking/focusing an anchor.

## Phase 3 — Refactor on segments

- [ ] Update `refactor.md` and `review.md` prompts for the unit contract and
      exact quote anchoring; keep defaults/override behavior.
- [ ] Rewrite payload build, validation, coverage invariant, and incomplete-plan
      checks for `unitId`s and `paragraph`/`block`/`label` items.
- [ ] Rewrite `applyPlan` to slice inline content verbatim, preserve marks/links/
      hard breaks, group paragraphs, assign IDs, and produce cut-pile blocks.
- [ ] Re-anchor open comments after apply; map flags from `unitId` to resulting
      blocks; write cuts/flags after a successful save.
- [ ] Update the Refactor preview to grouped paragraph cards with expandable
      segments, moved markers, and sentence cut snippets.
- [ ] Tests: golden plan fixtures, valid grouping/reordering/cutting, coverage
      failures, verbatim refusal, formatting preservation, split IDs, cut
      restore, undo, comment re-anchoring.

## Phase 4 — Performance and verification

- [ ] Extend perf harnesses with segmentation/validation/apply timings at 2k,
      5k, and 15k words; record results in `docs/perf.md`.
- [ ] Verify typing/open-page harnesses are unchanged and the 15k-word
      derive + validate target (≤ 10 ms) is met in the release baseline.
- [ ] Manual smoke: dictate one long ramble as a single paragraph, run Review
      (sentence highlights), run Refactor (intersentence cut/move/group), apply,
      undo, restore a cut.
- [ ] Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `cargo test`, and
      `cargo clippy -- -D warnings`.
