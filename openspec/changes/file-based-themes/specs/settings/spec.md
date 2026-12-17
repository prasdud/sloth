# settings — Delta Spec

## MODIFIED Requirements

### Requirement: Settings surface

The system SHALL provide a Settings window or sheet with the sections General,
Themes, AI Provider, Prompts, Data, and About. Settings SHALL be
keyboard-navigable and SHALL apply changes without a restart.

#### Scenario: Open settings

- **WHEN** the user presses `⌘,`
- **THEN** Settings opens to the last visited section.

#### Scenario: Navigate to Themes

- **WHEN** the user navigates the section tabs by pointer or keyboard
- **THEN** Themes is available between General and AI Provider and follows the
  same focus and selection behavior as the other sections.

### Requirement: Appearance

The Themes section SHALL offer every discovered named theme through a
keyboard-accessible selector and SHALL NOT offer System, Light, Dark, or a
follow-system option. The initial choices SHALL be Eden White and Eden Green.
The selected theme SHALL apply immediately and persist per library.

#### Scenario: Select Eden Green

- **WHEN** the user chooses Eden Green
- **THEN** the webview and native window use Eden Green immediately and
  `ui.theme` stores `eden-green` for the active library.

#### Scenario: Persist theme

- **WHEN** the app restarts and reopens the same library
- **THEN** the previously selected named theme is active before the workspace is
  exposed.

#### Scenario: Preferences are per library

- **WHEN** two libraries have different stored theme selections
- **THEN** opening each library applies its own selection, while a library with
  no stored selection uses Eden White.

#### Scenario: Discovered theme appears automatically

- **WHEN** a valid additional bundled theme is discovered
- **THEN** its derived label and stable ID appear in the Themes selector without
  a Settings code change.

#### Scenario: No follow-system preference

- **WHEN** the Themes selector is displayed
- **THEN** it contains named themes only and changing macOS appearance does not
  change the selection.
