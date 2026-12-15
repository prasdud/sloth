# ai-review — Delta Spec

## MODIFIED Requirements

### Requirement: Comment anchoring

Each comment SHALL anchor to its block and, when a valid `quote` is present, to
the exact quoted substring, disambiguated by prefix and suffix. The system
SHALL persist `blockId`, `quote`, `prefix`, and `suffix`. An empty `quote`
anchors to the whole block. A quote that cannot be found SHALL keep the comment
visible, marked unanchored, and SHALL NOT highlight the whole block.

#### Scenario: Sentence anchor

- **WHEN** a comment quotes "40% of jobs" and that text exists in the block
- **THEN** the highlight covers exactly that substring.

#### Scenario: Missing quote

- **WHEN** a comment quotes text that no longer exists
- **THEN** the comment remains visible on the block and is marked unanchored
  without a whole-block highlight.

#### Scenario: Duplicate quote

- **WHEN** the quoted text appears more than once in the block
- **THEN** prefix and suffix select the correct occurrence; if still ambiguous,
  the first occurrence is used.

#### Scenario: Multiple comments on one block

- **WHEN** several comments quote different sentences in the same block
- **THEN** each renders on its own span and overlapping spans are allowed.

### Requirement: Margin rendering and streaming

Comments SHALL render in the right margin (or an accessible inline list on
narrow windows), SHALL stream in as lines arrive, SHALL NOT cover the text, and
SHALL be rendered as ProseMirror decorations rather than document content.
Clicking a comment SHALL scroll to and highlight its anchor span; unanchored
comments scroll to the block and keep their unanchored state visible.

#### Scenario: Streaming

- **WHEN** the first valid comment line arrives
- **THEN** its card appears without waiting for the request to finish.

#### Scenario: Narrow window

- **WHEN** the window is narrower than 1,000 px
- **THEN** comments appear as a collapsible list below the toolbar instead of
  the margin.

#### Scenario: Click to anchor

- **WHEN** the user clicks a comment card
- **THEN** the editor scrolls to the quoted span and highlights only that span.

## ADDED Requirements

### Requirement: Re-anchoring across block changes

When an operation such as Refactor apply splits, reorders, or replaces blocks,
every open comment SHALL be re-anchored by resolving its stored quote and
prefix/suffix against the resulting blocks. On a match, its `blockId`,
`prefix`, and `suffix` SHALL be updated. A comment whose quote cannot be
resolved SHALL remain visible as unanchored or orphaned and SHALL NOT be
silently deleted.

#### Scenario: Split moves a quoted sentence

- **WHEN** Refactor splits a paragraph and moves the sentence a comment
  quoted into another block
- **THEN** the comment follows that sentence in its new block.

#### Scenario: Quote removed by apply

- **WHEN** the applied document no longer contains the quoted text
- **THEN** the comment remains visible as unanchored or orphaned.

### Requirement: Anchoring performance

Comment anchor resolution SHALL NOT run on the keystroke path. It SHALL run
when comments load or change, with active decoration positions mapped through
editor transactions.

#### Scenario: Typing with open comments

- **WHEN** the user types in a page with open comments
- **THEN** no full-page quote search runs per keystroke.
