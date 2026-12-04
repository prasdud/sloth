# ai-refactor — Delta Spec

## ADDED Requirements

### Requirement: Refactor trigger and preconditions

The system SHALL provide a Refactor action (button and `⌘⇧F`) with the same
preconditions as Review, plus: the page must contain at least two blocks and no
AI request may be running.

#### Scenario: Single block

- **WHEN** the page contains one block
- **THEN** Refactor is disabled with an explanation.

#### Scenario: Running request

- **WHEN** another AI request is active
- **THEN** Refactor is disabled until it completes or is cancelled.

### Requirement: Refactor request

The system SHALL send the page title and every block's ID, type, and exact text.
The model SHALL be instructed to return structure only and to never return text
for an existing block.

#### Scenario: Payload has no prose fields

- **WHEN** the request is built
- **THEN** it contains no generated summary, outline text, or suggested rewrites.

### Requirement: Refactor output contract

The provider SHALL return JSONL containing zero or more `flag` lines, exactly one
`outline` line, and zero or one `cuts` line.

- `flag`: `blockId`, `role`, `reason`
- `outline`: ordered `items`, each `{kind:"block", blockId}` or
  `{kind:"label", text, level}`
- `cuts`: `blockIds`

Allowed flag roles are `core_thesis`, `go_deeper`, `tangent`, and `unverified`.

#### Scenario: Unknown flag role

- **WHEN** a flag uses a role outside the allowlist
- **THEN** the flag line is discarded and counted as skipped; the plan may still
  apply if the coverage invariant holds.

#### Scenario: Missing outline

- **WHEN** no valid outline line is received
- **THEN** the plan is invalid and the document is unchanged.

### Requirement: Coverage invariant

The multiset of block IDs in `outline` block items plus `cuts` SHALL equal the
multiset of block IDs sent in the request, each exactly once. Missing, duplicate,
or unknown IDs SHALL invalidate the plan.

#### Scenario: Missing block

- **WHEN** the plan omits a block from both outline and cuts
- **THEN** the plan is rejected with the list of missing blocks.

#### Scenario: Duplicate block

- **WHEN** a block appears twice in the outline
- **THEN** the plan is rejected and the document is unchanged.

#### Scenario: Unknown ID

- **WHEN** the plan references an ID not in the request
- **THEN** the plan is rejected.

### Requirement: Label constraints

A label SHALL be 1–6 words and at most 60 characters, with no newline, and a
level of 2 or 3. A plan SHALL contain at most 30 labels. Labels SHALL be the only
new text the model can introduce.

#### Scenario: Overlong label

- **WHEN** a label exceeds 6 words or 60 characters
- **THEN** the plan is rejected.

#### Scenario: Too many labels

- **WHEN** a plan contains more than 30 labels
- **THEN** the plan is rejected.

### Requirement: Plan preview

Before applying, the system SHALL show the proposed outline order, inserted
labels, cut blocks, flags, and skipped-line count. The document SHALL remain
unchanged until the user chooses Apply.

#### Scenario: Discard

- **WHEN** the user discards the preview
- **THEN** the document, revision, and annotations are unchanged.

#### Scenario: Close during preview

- **WHEN** the app closes while a preview is open
- **THEN** the plan is lost and the document is unchanged.

### Requirement: Provisional labels

Inserted labels SHALL render with a tinted background and a left rule, marked
`source=ai` and `provisional=true`. The user SHALL be able to accept, reject, or
edit each label. Accepting clears the provisional state; rejecting deletes the
label; editing makes the text the user's.

#### Scenario: Accept all

- **WHEN** the user accepts all labels
- **THEN** they render as normal headings and no provisional styling remains.

#### Scenario: Reject

- **WHEN** the user rejects a label
- **THEN** the label is removed and the surrounding blocks close the gap in one
  undoable step.

#### Scenario: Edit

- **WHEN** the user edits provisional label text
- **THEN** the label becomes user-authored and is no longer marked AI.

### Requirement: Apply

Apply SHALL perform, in order: create an `ai_apply` version snapshot, build one
ProseMirror transaction that reorders blocks, inserts accepted labels, and
removes cut blocks, run a verbatim check, commit with one undo step, and
autosave. Cut blocks and flags SHALL be persisted in the same operation.

#### Scenario: Successful apply

- **WHEN** the user applies a valid plan
- **THEN** the outline order is visible, labels are provisional, cut blocks are
  in the cut pile, flags are in the gutter, and one `⌘Z` restores the pre-apply
  document.

#### Scenario: Save failure during apply

- **WHEN** the autosave after apply fails
- **THEN** the editor transaction is rolled back, the snapshot remains, and an
  error is shown.

#### Scenario: Re-apply

- **WHEN** the user applies a new Refactor plan to a page that already has
  refactor flags
- **THEN** the page's previous open refactor flags are replaced by the new
  plan's flags, and review comments are untouched.

### Requirement: Verbatim guarantee

For every block that is not an inserted label, the text before and after Apply
SHALL be byte-identical. Existing block IDs SHALL be preserved. Any mismatch
SHALL abort the apply.

#### Scenario: Rewritten prose

- **WHEN** any surviving block's text differs from its source
- **THEN** the apply is aborted, the document is unchanged, and the plan is
  reported as invalid.

#### Scenario: Moved block

- **WHEN** a block is reordered
- **THEN** its ID and exact text are unchanged; only its position changes.

### Requirement: Cut pile

Cut blocks SHALL be removed from the document and stored with their block JSON,
original position, and source version. The cut pile SHALL support preview,
restore, and export to `<page>.cuts.md`. Cuts SHALL never be purged automatically.

#### Scenario: Restore a cut

- **WHEN** the user restores a cut block
- **THEN** it is inserted at the end of the document, keeps its block ID, and the
  cut row is marked restored.

#### Scenario: Export cuts

- **WHEN** the user exports the cut pile
- **THEN** a Markdown file is written containing only the cut blocks in their
  original order.

#### Scenario: Comments on cut blocks

- **WHEN** a block with open review comments is cut
- **THEN** those comments move to the Orphans section and remain dismissible.

### Requirement: Refactor flags

Flags SHALL render as gutter markers for `core_thesis`, `go_deeper`, `tangent`,
and `unverified`, SHALL persist as `annotations` with `kind='flag'`, and SHALL
scroll to the block when clicked.

#### Scenario: Flag persistence

- **WHEN** the app restarts
- **THEN** flags are still attached to their blocks.

### Requirement: No AI prose

The system SHALL NOT insert, rewrite, or suggest sentences. It SHALL ignore any
provider field that contains replacement text for an existing block, and it
SHALL reject a plan that attempts to add text outside labels.

#### Scenario: Prose field

- **WHEN** a provider returns a `rewrite` or `summary` field
- **THEN** the field is ignored and the document is unchanged.

### Requirement: Undo and failure

A cancelled, invalid, or failed Refactor SHALL leave the document unchanged.
Undo after a successful Apply SHALL restore the exact previous `doc_json`,
including block IDs and order.

#### Scenario: Cancel

- **WHEN** the user cancels during streaming
- **THEN** no document change occurs and any partial plan is discarded.

#### Scenario: Undo

- **WHEN** the user presses `⌘Z` after a successful apply
- **THEN** the document matches the pre-apply snapshot exactly.

### Requirement: Deferred transformations

v1 Refactor SHALL NOT convert blocks into tables and SHALL NOT nest blocks
inside other blocks. Tables and intra-page nesting are deferred to v1.1.

#### Scenario: Table request

- **WHEN** the provider proposes a table conversion
- **THEN** the proposal is ignored and counted as skipped.
