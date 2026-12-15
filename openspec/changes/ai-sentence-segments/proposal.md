# ai-sentence-segments — Sentence-level AI units

## Why

A voice ramble usually arrives as one long paragraph with one `blockId`.
Review can then only highlight the whole block and quote-level anchoring is not
implemented, while Refactor can only reorder or cut whole blocks and cannot
split one. That makes the core AI features weak for the app's primary input:
long, unstructured dictation.

The editor block should stay the unit for editing and Markdown. The AI needs a
finer derivative unit: a sentence-level **segment**.

## What Changes

- Derive sentence segments locally from text blocks at AI run time. Segments
  are ephemeral request references, not stored in `doc_json` or SQLite.
- **Review:** implement the existing anchored-quote contract as exact text-span
  highlights, with prefix/suffix disambiguation, click-to-scroll, stale-quote
  state, and re-anchoring after edits or block splits.
- **Refactor:** operate on segments instead of blocks. The plan groups
  segments into paragraphs, cuts segments, and flags segments; coverage is
  enforced per segment. Apply slices the original inline content verbatim into
  new blocks, preserving marks and links.
- Allow Refactor on a single long paragraph when it yields at least two
  segments.
- Keep a user-triggered transcript formatter or in-house transcription as a
  future input-quality feature; it is not required for this fix.

## Locked Decisions

| Decision | Choice |
| --- | --- |
| Editor/Markdown unit | Block (unchanged) |
| AI unit | Derived sentence segment, computed per request |
| Persistence | None; segments live only for one run/preview/apply |
| Segmentation | Deterministic local splitter; punctuation/line breaks first, bounded fallback for unpunctuated runs |
| Formatting | Kept segments preserve inline marks, links, and hard breaks |
| Prose | Never generated or rewritten; segment text is sliced verbatim |
| Voice input | Works for BYO transcription, future in-house voice, typed text, and pasted text |

## Scope

### In scope

- Segment derivation and validation with tests.
- Review quote-span anchoring, highlighting, scrolling, unanchored state, and
  re-anchoring after apply.
- Refactor segment contract, prompts, apply, cut pile, flags, and grouped
  preview.
- Performance checks for derivation, validation, and apply.

### Out of scope

- Changing the editor schema, Markdown export, or SQLite schema.
- Built-in transcription or an automatic transcript cleaner.
- Sentence-level editing UX (sentence-per-block documents).
- Multi-page chunking.

## Impact

- Frontend AI modules (`src/ai/`), editor comment decorations, prompts, and
  tests change.
- No Rust persistence migration and no new dependencies are required.
- Existing Review contract stays block-based with `quote`; Refactor's output
  contract changes from block IDs to segment IDs.
