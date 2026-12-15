# ai-sentence-segments — Design

## 1. Segments

Segments are built by the frontend from the current `docJson` when Review or
Refactor starts. They are never written to `doc_json`, `markdown_cache`, or
SQLite.

- Only top-level text blocks are segmented:
  - non-empty `paragraph` → one or more sentence segments;
  - `heading` and `codeBlock` → one atomic segment;
  - other top-level blocks (`bulletList`, `orderedList`, `blockquote`, `table`,
    `horizontalRule`) → one atomic segment holding the block's plain text, kept
    or cut as a whole node.
- Empty top-level blocks are atomic units with empty text.
- A paragraph segment is a contiguous span of its block's inline content, not
  just a text string. It retains the ProseMirror slice (marks, links, hard
  breaks) so apply can reassemble blocks without losing formatting.
- Segments partition the paragraph in order: concatenating all segment plain
  texts reproduces the block's plain text exactly. Boundary whitespace is
  trimmed when text is shown separately; joining non-adjacent segments uses a
  single space.
- Splitting rules:
  1. end a segment at sentence-ending punctuation (`.`, `!`, `?`, including
     runs such as `...` or `?!`) or a hard break;
  2. if a run exceeds 60 words without a boundary, end at the last clause
     punctuation or whitespace before 60 words;
  3. trailing text becomes the last segment.
- Each request assigns a unique `unitId` (for example `blockId:index`) and
  records the source `blockId`, type, plain `text`, and source slice. IDs are
  valid only for that request.

## 2. Review anchoring

Review keeps its current payload and JSONL contract: a comment references a
`blockId` and an optional exact `quote`.

- Resolve `quote` to a character range inside the block; `prefix` and `suffix`
  disambiguate repeated quotes.
- Persist `blockId`, `quote`, `prefix`, and `suffix`.
- Render each comment as a range decoration over the exact span. Multiple
  comments on one block render independently.
- Clicking a comment scrolls to and highlights its span.
- A quote that cannot be resolved stays visible as `unanchored`; it does not
  highlight the whole block.
- After a Refactor apply (or any block split/reorder), re-anchor open comments
  by searching the resulting blocks for the stored quote. Update `blockId`,
  `prefix`, and `suffix` on a match; keep unmatched comments visible as
  unanchored or orphaned. Never delete them silently.

## 3. Refactor contract

Request:

```json
{
  "mode": "refactor",
  "pageTitle": "…",
  "roles": ["core_thesis", "go_deeper", "tangent", "unverified"],
  "units": [
    { "unitId": "b1:0", "blockId": "b1", "type": "paragraph", "text": "First sentence." },
    { "unitId": "b1:1", "blockId": "b1", "type": "paragraph", "text": "Second sentence." }
  ]
}
```

Output JSONL:

```json
{"type":"flag","unitId":"b1:0","role":"core_thesis","reason":"This is the claim."}
{"type":"outline","items":[
  {"kind":"paragraph","unitIds":["b1:0","b1:2"]},
  {"kind":"label","text":"Pricing","level":2},
  {"kind":"paragraph","unitIds":["b1:1"]},
  {"kind":"block","unitId":"b2:0"}
]}
{"type":"cuts","unitIds":["b1:3"]}
```

Rules:

- `paragraph` items contain one or more paragraph `unitId`s; each becomes one
  new paragraph block.
- `block` items reference an atomic unit; the original block node is copied
  verbatim.
- `label` constraints are unchanged (≤ 6 words, ≤ 60 characters, level 2/3,
  ≤ 30 labels).
- Coverage: every submitted `unitId` appears exactly once across outline
  `paragraph`/`block` items and `cuts`. Missing, duplicate, or unknown IDs
  invalidate the whole plan.
- Flags reference submitted `unitId`s; limits are unchanged (≤ 40 flags,
  1–160 character single-line reason). Flags on cut units are dropped at apply.
- At least one unit is kept.

## 4. Apply and IDs

1. Snapshot the page as `ai_apply`, as today.
2. Build the new document from the plan:
   - `paragraph` items become new paragraph nodes assembled from the exact
     inline slices of their units, with boundary whitespace normalized to one
     space;
   - `block` items clone the original node;
   - labels become provisional heading nodes with fresh UUIDv7 IDs.
3. Verify every kept unit's plain text and inline content appear unchanged
   before committing; abort on any mismatch.
4. IDs: an intact source block keeps its `blockId`; when a source block is
   split, the first resulting block in outline order keeps the original ID and
   the others get fresh UUIDv7 IDs. Cut units become cut-pile blocks (first
   piece keeps the source ID if nothing else from that block remains).
5. Save through the existing flush/rollback path; write cut blocks, flags, and
   re-anchor comments only after the save succeeds.
6. Undo, version history, cut restore, and cut export behave as today.

## 5. Preview UX

Do not render the full flattened segment list by default. The Refactor preview
shows:

- proposed paragraphs as grouped cards with a short text excerpt, expandable to
  show their segments and moved markers;
- labels inline where they will appear;
- cut units as short sentence snippets under "To cut";
- flags as today, resolved to their source block/segment.

The editor and all panels stay unchanged otherwise.

## 6. Performance

- Segmentation, validation, and apply run only on explicit AI actions, never on
  keystrokes, selection, or autosave.
- Target at the 15,000-word cap: derive + validate ≤ 10 ms; apply within the
  existing 50 ms autosave budget. Baseline harnesses are extended to check.
- Comment anchor resolution runs when comments load/change and after saves,
  debounced off the typing path. Active positions map through transactions.
- Preview renders grouped cards, not every segment by default.

## 7. Non-goals

- Automatic transcript cleanup, punctuation insertion, or filler removal.
- Making every sentence its own editor block.
- Storing segments in the database.
- Model-generated prose of any kind.
