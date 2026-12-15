# ai-refactor — Delta Spec

## MODIFIED Requirements

### Requirement: Refactor trigger and preconditions

The system SHALL provide a Refactor action (button and `⌘⇧F`) with the same
preconditions as Review, plus: the page must contain at least two derived AI
units and no AI request may be running. The trigger SHALL NOT require two
editor blocks.

#### Scenario: Single paragraph with several sentences

- **WHEN** the page is one paragraph that splits into two or more units
- **THEN** Refactor is enabled.

#### Scenario: Single unit

- **WHEN** the page yields fewer than two units
- **THEN** Refactor is disabled with an explanation.

### Requirement: Refactor request

The system SHALL send the page title and every derived unit's `unitId`,
`blockId`, type, and exact text. The payload SHALL contain no generated
summary, outline text, or suggested rewrites.

#### Scenario: Payload has no prose fields

- **WHEN** the request is built
- **THEN** it contains no generated summary, outline text, or suggested
  rewrites.

### Requirement: Refactor output contract

The provider SHALL return JSONL containing zero or more `flag` lines, exactly
one `outline` line, and exactly one `cuts` line.

- `flag`: `unitId`, `role`, `reason`
- `outline`: ordered `items`, each one of:
  - `{kind:"paragraph", unitIds:[…]}` containing one or more paragraph units,
  - `{kind:"block", unitId}` referencing an atomic unit,
  - `{kind:"label", text, level}`
- `cuts`: `unitIds`

Allowed flag roles are `core_thesis`, `go_deeper`, `tangent`, and `unverified`.

#### Scenario: Unknown flag role

- **WHEN** a flag uses a role outside the allowlist
- **THEN** the flag line is rejected and counted as skipped.

#### Scenario: Missing outline

- **WHEN** no valid outline line is received
- **THEN** the plan is invalid and the document is unchanged.

#### Scenario: Invalid item

- **WHEN** a `paragraph` item has no unit IDs, or an item references an atomic
  unit in a `paragraph` group or a paragraph unit as a `block`
- **THEN** the plan is invalid and the document is unchanged.

### Requirement: Coverage invariant

The multiset of unit IDs in outline `paragraph` and `block` items plus `cuts`
SHALL equal the multiset of unit IDs sent in the request, each exactly once.
Missing, duplicate, or unknown IDs SHALL invalidate the plan.

#### Scenario: Missing unit

- **WHEN** the plan omits a unit from both outline and cuts
- **THEN** the plan is rejected with the list of missing units.

#### Scenario: Duplicate unit

- **WHEN** a unit appears twice in the outline
- **THEN** the plan is rejected and the document is unchanged.

#### Scenario: Unknown ID

- **WHEN** the plan references a unit ID not in the request
- **THEN** the plan is rejected.

### Requirement: Plan preview

Before applying, the system SHALL show the proposed outline grouped by
proposed paragraph, inserted labels, cut units, flags, and skipped-line count.
Paragraph groups SHALL show a short excerpt and expand to their units; the full
unit list SHALL NOT be rendered flat by default. The document SHALL remain
unchanged until the user chooses Apply.

#### Scenario: Grouped preview

- **WHEN** a plan groups ten units into two paragraphs
- **THEN** the preview shows two expandable paragraph cards with excerpts and
  the cut units as sentence snippets.

#### Scenario: Discard

- **WHEN** the user discards the preview
- **THEN** the document, revision, and annotations are unchanged.

## ADDED Requirements

### Requirement: Derived AI units

The frontend SHALL derive AI units from the current document at Refactor start.
Units SHALL NOT be stored in `doc_json`, `markdown_cache`, or SQLite.

- Top-level non-empty paragraphs SHALL split into ordered sentence segments that
  partition the block's plain text, preferring sentence punctuation and hard
  breaks and using a bounded local fallback for unpunctuated runs.
- Headings, code blocks, and other top-level blocks SHALL remain one atomic unit
  each, preserving their node type.
- Each unit SHALL carry a unique request-scoped `unitId`, its source `blockId`,
  its type, and its exact text, and SHALL retain the source inline slice so
  formatting survives apply.

#### Scenario: Long rambling paragraph

- **WHEN** a page has one 2,000-word paragraph with punctuation
- **THEN** Refactor receives multiple sentence units from that block.

#### Scenario: Unpunctuated speech

- **WHEN** a paragraph has no sentence punctuation for more than 60 words
- **THEN** it is split deterministically at a clause or whitespace boundary
  without losing or duplicating any characters.

#### Scenario: Atomic block

- **WHEN** a page contains a heading, code block, list, table, or blockquote
- **THEN** the block is submitted as one unit and kept or cut as a whole node.

### Requirement: Apply preserves text and formatting

Apply SHALL build the new document only from source slices: paragraph groups
combine the exact inline content of their units with single-space boundary
normalization, atomic blocks are cloned verbatim, and labels follow existing
provisional-heading rules. Before committing, the system SHALL verify that
every kept unit's plain text and inline formatting are unchanged. Any mismatch
SHALL abort the apply and leave the document unchanged.

A source block that remains intact SHALL keep its `blockId`. When a block is
split, the first resulting block in outline order SHALL keep the original ID
and later pieces SHALL get fresh UUIDv7 IDs. Cut units SHALL be written to the
cut pile as blocks linked to the `ai_apply` snapshot. Flags SHALL map from
their unit to the resulting block; flags on cut units are dropped.

#### Scenario: Verbatim refusal

- **WHEN** a rebuilt paragraph or unit differs from its source text or inline
  marks
- **THEN** apply aborts, the editor document is rolled back, and no cuts or
  flags are written.

#### Scenario: Formatting preserved

- **WHEN** a sentence with bold text, a link, or a hard break is moved into
  another paragraph group
- **THEN** the resulting paragraph preserves those marks and breaks.

#### Scenario: Split IDs

- **WHEN** a paragraph block is split into three blocks
- **THEN** the first keeps the original `blockId` and the other two receive new
  UUIDv7 IDs.

#### Scenario: Cut sentence

- **WHEN** one sentence of a paragraph is cut
- **THEN** it appears in the cut pile as a block, restorable at the end of the
  page with undo and version history unchanged.

### Requirement: AI unit performance

Segment derivation, semantic validation, and plan application SHALL run only on
explicit AI actions, never on keystrokes, selection, page open, or autosave
writes. At the 15,000-word page cap, derivation plus validation SHALL complete
within 10 ms in a release build, and apply SHALL stay within the existing 50 ms
autosave budget.

#### Scenario: Typing path unchanged

- **WHEN** the user types in a 25,000-word page
- **THEN** no segmentation or segment validation runs on the keystroke path.

#### Scenario: Fifteen-thousand-word page

- **WHEN** the user runs Refactor on a 15,000-word page
- **THEN** derive plus validate takes at most 10 ms in the release baseline.
