# app-shell — Delta Spec

## ADDED Requirements

### Requirement: First-run library setup

On first launch the system SHALL explain that Sloth Note is local-first, requires
no account, and stores notes in a local library. It SHALL offer the default
location `~/Documents/Sloth Note/` and the option to choose or create another
folder.

#### Scenario: Default library

- **WHEN** the user accepts the default location on first launch
- **THEN** the system creates the library folder, database, and `backups/`
  directory, then opens an empty page tree.

#### Scenario: Custom library

- **WHEN** the user selects an existing empty folder
- **THEN** the system initializes the library there and remembers it as the most
  recent library.

#### Scenario: Non-empty folder without a library

- **WHEN** the user selects a folder that contains files but no
  `sloth-note.db`
- **THEN** the system asks for explicit confirmation before initializing and
  never deletes or moves existing files.

### Requirement: Window and layout

The system SHALL present a single macOS window with a sidebar and a content
area. The sidebar SHALL be resizable within 220–360 px. The content area SHALL
center prose at a readable measure of 60–75 characters.

#### Scenario: Minimum size

- **WHEN** the window is resized to its minimum
- **THEN** the sidebar remains usable and the editor does not overflow
  horizontally.

#### Scenario: Sidebar toggle

- **WHEN** the user presses `⌘\`
- **THEN** the sidebar collapses or expands, and the editor keeps focus and
  scroll position.

### Requirement: Page-tree navigation

The system SHALL navigate pages only through the sidebar tree and a quick
switcher. It SHALL NOT provide browser-style top tabs in v1.

#### Scenario: Open a page

- **WHEN** the user clicks a page in the sidebar
- **THEN** that page replaces the current page in the content area after flushing
  any pending autosave.

#### Scenario: Quick switcher

- **WHEN** the user presses `⌘K` and types
- **THEN** matching pages are ranked by title and body, and `Enter` opens the
  highlighted page.

#### Scenario: Back and forward

- **WHEN** the user presses `⌘[` or `⌘]`
- **THEN** the previously visited pages are restored in order.

### Requirement: Keyboard shortcuts

The system SHALL provide at least:

- `⌘N` new page
- `⌘⇧N` new child page
- `⌘K` quick switcher
- `⌘\` toggle sidebar
- `⌘⇧R` run Review
- `⌘⇧F` run Refactor
- `⌘S` save now
- `⌘Z` / `⌘⇧Z` undo/redo in the editor
- `⌘⌥1/2/3` heading levels

#### Scenario: Shortcut conflict

- **WHEN** focus is inside the editor and a shortcut belongs to the editor
- **THEN** the editor handles it and the app shell does not intercept it.

### Requirement: Theme

The system SHALL support light, dark, and follow-system themes. The choice SHALL
persist per user and apply without a reload.

#### Scenario: System change

- **WHEN** the macOS appearance changes while the theme is "system"
- **THEN** the UI updates within one second.

### Requirement: Error surfaces

The system SHALL surface recoverable errors as a non-blocking banner with a
retry action, and unrecoverable errors as a blocking screen with an export or
restore path.

#### Scenario: Autosave failure

- **WHEN** an autosave fails
- **THEN** the editor keeps the unsaved text, shows a persistent banner, and
  offers Retry.

#### Scenario: Corrupt database

- **WHEN** the database fails its integrity check at launch
- **THEN** the app opens in read-only recovery mode and offers the most recent
  backup, without writing to the corrupt database.

### Requirement: No telemetry

The system SHALL NOT collect analytics, crash reports, usage data, or send
network requests unrelated to the configured AI provider.

#### Scenario: Offline launch

- **WHEN** the app launches without network access
- **THEN** all local features work and only AI actions report an offline error.
