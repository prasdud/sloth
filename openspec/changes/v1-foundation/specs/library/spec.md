# library — Delta Spec

## ADDED Requirements

### Requirement: Library layout

The system SHALL store a library as a folder containing `sloth-note.db` and a
`backups/` directory. The default location SHALL be `~/Documents/Sloth Note/`.
The library path SHALL be user-selectable and remembered.

#### Scenario: Fresh library

- **WHEN** a library is created
- **THEN** the database contains the v1 schema and `schema_migrations` records
  version 1.

#### Scenario: Reopen library

- **WHEN** the user reopens a previously used library
- **THEN** the page tree, order, and expanded state are restored.

### Requirement: Schema migrations

The system SHALL apply versioned, append-only migrations at launch inside a
transaction. It SHALL refuse to open a database whose schema version is newer
than the application supports.

#### Scenario: Migration failure

- **WHEN** a migration fails
- **THEN** the transaction rolls back, the app opens read-only, and the error is
  reported with the migration version.

### Requirement: Page CRUD

The system SHALL create, read, rename, duplicate, soft-delete, restore, and purge
pages. Every page SHALL have a UUIDv7 `id`, a title, a `parent_id`, a fractional
`position`, `doc_json`, `markdown_cache`, timestamps, and a monotonically
increasing `rev`.

#### Scenario: Rename

- **WHEN** the user renames a page
- **THEN** only the title changes; the page ID, content, comments, and position
  are preserved.

#### Scenario: Duplicate

- **WHEN** the user duplicates a page with children
- **THEN** the copy receives new page IDs and new block IDs, and no comments,
  flags, cuts, or versions are copied.

#### Scenario: Empty title

- **WHEN** the user clears a title
- **THEN** the system stores "Untitled" and keeps the page focusable.

### Requirement: Page tree integrity

The system SHALL maintain a tree with no cycles and no orphaned pages. Moving a
page SHALL update `parent_id` and `position` in a single transaction.

#### Scenario: Move into descendant

- **WHEN** the user attempts to move a page into one of its own descendants
- **THEN** the move is rejected and the tree is unchanged.

#### Scenario: Delete a parent

- **WHEN** the user deletes a page that has children
- **THEN** the system asks whether to move children up or delete the subtree, and
  performs the chosen action atomically.

### Requirement: Drag-and-drop tree

The system SHALL allow dragging any page onto any other page to nest it, and
between siblings to reorder it. Drop targets SHALL show before/after/inside
indicators, and the operation SHALL be keyboard-accessible through Move Up,
Move Down, and Move Into commands.

#### Scenario: Nest by drag

- **WHEN** a page is dropped on the middle of another page
- **THEN** it becomes the last child of that page and the tree updates without a
  reload.

#### Scenario: Reorder by drag

- **WHEN** a page is dropped on the top or bottom edge of a sibling
- **THEN** it is inserted before or after that sibling and only affected rows
  are updated.

### Requirement: Autosave

The system SHALL autosave edits with a 500 ms debounce and SHALL flush pending
edits on blur, page switch, AI trigger, and window close. Each write SHALL
include an expected `rev`; mismatches SHALL be rejected without overwriting.

#### Scenario: Successful save

- **WHEN** the user stops typing for 500 ms
- **THEN** the system writes the document and Markdown cache in one transaction,
  increments `rev`, updates search, and shows Saved.

#### Scenario: Stale write

- **WHEN** a write arrives with an expected `rev` that does not match the database
- **THEN** the write is rejected, the editor stays dirty, and a conflict banner
  appears.

### Requirement: Trash

The system SHALL soft-delete pages, exclude them from the tree and search, and
provide restore and permanent delete from a Trash view.

#### Scenario: Restore

- **WHEN** the user restores a trashed page whose parent still exists
- **THEN** the page returns to its previous parent and position.

#### Scenario: Restore with missing parent

- **WHEN** the parent was permanently deleted
- **THEN** the page is restored at the root.

### Requirement: Search

The system SHALL maintain an FTS5 index of titles and Markdown content and SHALL
update it in the same transaction as saves, deletes, restores, and imports.
Deleted pages SHALL NOT appear in results.

#### Scenario: Body match

- **WHEN** the user searches a phrase that appears only in a page body
- **THEN** the page appears in results with a short matching excerpt.

### Requirement: Markdown import

The system SHALL import one or more Markdown files, or a folder, into the
selected parent. It SHALL read YAML frontmatter `title` and `id` when present,
preserve unsupported constructs as raw blocks, and run one transaction per page.

#### Scenario: Import with ID

- **WHEN** an imported file has a frontmatter `id` that does not exist locally
- **THEN** the page keeps that ID; if it exists, a new ID is generated.

#### Scenario: Partial failure

- **WHEN** one file in a batch fails to parse
- **THEN** successfully imported pages remain, and the failure is reported per
  file.

### Requirement: Markdown export

The system SHALL export one page or the whole library to a chosen folder,
mirroring the page tree, writing sanitized filenames with collision suffixes,
YAML frontmatter (`id`, `title`, `created`, `updated`), and a `manifest.json`.
Export SHALL be one-way and SHALL NOT alter the library.

#### Scenario: Filename collision

- **WHEN** two sibling pages are titled "Notes"
- **THEN** the exported files are `Notes.md` and `Notes (2).md`.

#### Scenario: Deterministic content

- **WHEN** the same library is exported twice without changes
- **THEN** the Markdown bodies and filenames are identical.

### Requirement: Backups

The system SHALL create a daily database backup and a Markdown export archive,
retain 7 daily and 4 weekly backups, and provide "Backup now". Backups SHALL be
created without blocking the editor.

#### Scenario: Launch backup

- **WHEN** the app launches and the last backup is older than 24 hours
- **THEN** a backup runs in the background after the UI is interactive.

#### Scenario: Restore from backup

- **WHEN** the user restores a backup
- **THEN** the system creates a safety copy of the current database first, then
  replaces the library and relaunches into it.

### Requirement: Database integrity

The system SHALL run an integrity check at launch. On failure it SHALL NOT write
to the database and SHALL offer the newest valid backup.

#### Scenario: Corrupt file

- **WHEN** the integrity check fails
- **THEN** the app opens read-only and presents recovery options.
