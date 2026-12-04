# versioning — Delta Spec

## ADDED Requirements

### Requirement: Snapshot creation

The system SHALL store full-document snapshots in `page_versions` with a
`source` of `autosave`, `manual`, `ai_apply`, `restore`, or `import`.

#### Scenario: Before AI apply

- **WHEN** a Refactor plan is applied
- **THEN** a snapshot with `source='ai_apply'` is written before the document
  changes.

#### Scenario: Manual version

- **WHEN** the user chooses "Save version"
- **THEN** a snapshot with `source='manual'` is written immediately.

#### Scenario: Restore

- **WHEN** the user restores a version
- **THEN** a snapshot of the current document with `source='restore'` is written
  before loading the selected version.

#### Scenario: Hourly autosave

- **WHEN** the page is dirty and the last autosave snapshot is at least one hour
  old
- **THEN** an `autosave` snapshot is written alongside the normal save.

#### Scenario: Import

- **WHEN** a page is imported
- **THEN** its initial document is stored with `source='import'`.

### Requirement: Retention

The system SHALL retain all `manual`, `ai_apply`, and `restore` versions for 90
days; hourly `autosave` versions for 7 days; and one `autosave` per day for 90
days. It SHALL cap each page at 200 versions and prune `autosave` versions first,
oldest first.

#### Scenario: Cap reached

- **WHEN** a page has 200 versions and a new snapshot is created
- **THEN** the oldest eligible `autosave` version is pruned; manual and AI
  versions are kept.

#### Scenario: Pruning order

- **WHEN** pruning runs
- **THEN** only autosave versions are pruned until the cap is met.

### Requirement: History panel

The system SHALL show a history panel listing timestamp, source badge, and size
for each version, with a read-only preview and a Restore action.

#### Scenario: Preview

- **WHEN** the user selects a version
- **THEN** a read-only preview of that document appears without changing the
  current page.

#### Scenario: Empty history

- **WHEN** a page has no versions
- **THEN** the panel shows an empty state and a "Save version" action.

### Requirement: Restore behavior

Restoring SHALL copy the selected version into the current page and write it as
the new current state. The selected version SHALL NOT be modified.

#### Scenario: Restore then undo

- **WHEN** the user restores a version and presses `⌘Z`
- **THEN** the editor returns to the pre-restore content and the next autosave
  persists it.

#### Scenario: Restore twice

- **WHEN** the user restores the same version twice
- **THEN** both restores succeed and each creates its own safety snapshot.

### Requirement: Version diff summary

The system SHALL show a block-level summary of additions and removals between a
selected version and the current document. It SHALL NOT need to render an inline
word-level diff in v1.

#### Scenario: Reordered blocks

- **WHEN** only block order changed
- **THEN** the summary reports "reordered" rather than additions or removals.

### Requirement: Crash recovery

The system SHALL persist autosaves often enough that a crash loses at most the
last 500 ms of typing.

#### Scenario: Process kill

- **WHEN** the app is killed without a clean shutdown
- **THEN** relaunching restores the latest saved document and the WAL contains no
  partially committed write.

### Requirement: Storage bounds

Snapshots SHALL be stored as full `doc_json`. The system SHALL record
`size_bytes` per version and SHALL prune before the page's version storage
exceeds 50 MB.

#### Scenario: Large page

- **WHEN** a page's versions exceed 50 MB
- **THEN** the oldest autosave versions are pruned until the limit is met or
  only protected versions remain.
