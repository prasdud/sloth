# editor — Delta Spec

## ADDED Requirements

### Requirement: Supported document schema

The editor SHALL support paragraphs, headings levels 1–3, bullet and ordered
lists, list items, blockquotes, fenced code blocks, tables, horizontal rules,
hard breaks, and the inline marks bold, italic, strikethrough, code, and link.

#### Scenario: Unsupported paste

- **WHEN** content containing an unsupported element is pasted
- **THEN** the supported parts are converted and the unsupported parts are
  preserved as plain text or a raw block, never silently dropped.

### Requirement: Persistent block IDs

Every block-level node SHALL carry a UUIDv7 `blockId` attribute. IDs SHALL be
assigned on creation, preserved through edits, moves, undo/redo, save, and
restore, and SHALL never be rewritten for an existing block.

#### Scenario: New block

- **WHEN** the user presses Enter to create a new paragraph
- **THEN** the new block receives a new `blockId` and the previous block keeps
  its ID.

#### Scenario: Paste duplicate

- **WHEN** a block is copied and pasted
- **THEN** the pasted copy receives a new `blockId`.

#### Scenario: Undo

- **WHEN** the user undoes a block split
- **THEN** the restored block keeps its original ID.

### Requirement: Slash menu

Typing `/` at the start of an empty block SHALL open a keyboard-navigable menu
offering heading 1–3, bullet list, ordered list, blockquote, code block, table,
and divider. Selecting an item SHALL transform the current block or insert the
chosen block.

#### Scenario: Keyboard flow

- **WHEN** the user types `/h2` and presses Enter
- **THEN** the current block becomes a level-2 heading and the menu closes.

#### Scenario: Escape

- **WHEN** the menu is open and the user presses Escape
- **THEN** the menu closes and the typed `/` remains as text.

### Requirement: Markdown input rules

The editor SHALL convert `# `, `## `, `### `, `- `, `* `, `1. `, `> `, and
fenced code markers into the corresponding block at the start of a line.

#### Scenario: Heading shortcut

- **WHEN** the user types `## ` at the start of a paragraph
- **THEN** the block becomes a level-2 heading.

### Requirement: Block drag handle

The editor SHALL provide a left-margin handle for each block. Dragging SHALL
reorder blocks within the page and SHALL be cancellable with Escape.

#### Scenario: Reorder

- **WHEN** the user drags block C above block A
- **THEN** the document order becomes C, A, B and the operation is one undo step.

#### Scenario: Cancel

- **WHEN** the user presses Escape mid-drag
- **THEN** the document order is unchanged.

### Requirement: Inline formatting menu

Selecting text SHALL show a compact menu for bold, italic, strikethrough, code,
and link. The menu SHALL be keyboard-accessible and SHALL NOT obscure the
selection.

#### Scenario: Link

- **WHEN** the user selects text and chooses Link
- **THEN** a URL field appears, and confirming wraps the selection in a link mark.

### Requirement: Markdown serialization

The system SHALL serialize the document to Markdown on every save and store it
in `markdown_cache`. Loading SHALL parse stored `doc_json`, not re-parse
Markdown. A golden-file corpus SHALL verify round-trip behavior for every
supported construct.

#### Scenario: Round-trip

- **WHEN** a document containing headings, nested lists, a table, a quote, and a
  code fence is serialized and parsed again
- **THEN** the resulting document has the same block structure and text.

#### Scenario: Serializer failure

- **WHEN** a supported construct fails the golden corpus
- **THEN** the build fails until the serializer or the corpus is corrected.

### Requirement: Paste behavior

Plain-text paste SHALL be the default. Markdown paste SHALL be available via a
shortcut, and HTML paste SHALL be sanitized into supported nodes. Pasting SHALL
preserve line breaks and SHALL NOT execute scripts or embed remote content.

#### Scenario: Paste Markdown

- **WHEN** the user pastes Markdown with `⌘⇧V`
- **THEN** headings, lists, and emphasis are converted into editor nodes.

#### Scenario: Paste HTML

- **WHEN** the user pastes rich HTML
- **THEN** supported formatting is kept, scripts and styles are removed, and
  images are reduced to their alt text.

### Requirement: Undo and redo

The editor SHALL support at least 200 undo steps. Structural AI operations
SHALL be grouped into a single undo step per apply.

#### Scenario: Undo after save

- **WHEN** the user undoes edits after an autosave
- **THEN** the editor reverts in-session and the next autosave persists the
  reverted state.

### Requirement: Focus mode

Focus mode SHALL dim all but the block containing the cursor and SHALL hide
non-essential chrome. Entering and leaving SHALL preserve cursor and scroll
position.

#### Scenario: Toggle

- **WHEN** the user toggles focus mode
- **THEN** only the active block is fully opaque and the toolbar is hidden.

### Requirement: IME and dictation

The editor SHALL respect composition events and SHALL NOT corrupt text during
fast streaming insertion from OS dictation tools.

#### Scenario: Composition

- **WHEN** the user composes text with an IME
- **THEN** intermediate composition text is not committed to the document until
  composition ends.

#### Scenario: Fast insertion

- **WHEN** 500 characters arrive within one second through simulated dictation
- **THEN** no characters are dropped, duplicated, or reordered.

### Requirement: Editor performance

At 25,000 words, keystroke latency at p95 SHALL be at most 16 ms in a release
build, and opening the page SHALL take at most 300 ms.

#### Scenario: Large document

- **WHEN** a 25,000-word page is opened and edited continuously for 60 seconds
- **THEN** the p95 keystroke latency stays within budget and memory does not grow
  without bound.
