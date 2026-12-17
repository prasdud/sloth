# app-shell — Delta Spec

## MODIFIED Requirements

### Requirement: Theme

The system SHALL support Eden White, Eden Green, and other valid discovered
named themes. The choice SHALL persist per library and apply without a reload.
Eden White SHALL be the default before first render, during onboarding, and for
a library without a valid preference. The system SHALL NOT provide a
follow-system preference or recolor the app when macOS appearance changes.

The active theme SHALL also determine native window chrome through its declared
`color-scheme`: light themes SHALL call Tauri with `light`, and dark themes with
`dark`. Native synchronization SHALL NOT fall back to the OS merely because a
theme is custom.

Legacy preferences SHALL resolve without a database migration: `light` resolves
to `eden-white`, `dark` to `eden-green`, and `system` to `eden-white`. Missing,
empty, or unknown IDs SHALL resolve to `eden-white`. A discovered ID SHALL apply
as stored, and the next explicit selection SHALL save its canonical ID.

#### Scenario: Fresh launch

- **WHEN** the app opens without a stored library theme
- **THEN** the opening screen, onboarding, workspace, and native window use Eden
  White's light appearance.

#### Scenario: Stored theme before workspace

- **WHEN** a healthy library has a stored Eden Green preference
- **THEN** Eden Green is applied before the workspace is exposed.

#### Scenario: Native appearance for a custom theme

- **WHEN** a selected custom theme declares `color-scheme: dark`
- **THEN** the native window uses dark chrome regardless of the current macOS
  appearance.

#### Scenario: Operating system appearance changes

- **WHEN** macOS switches between light and dark while Sloth Note is open
- **THEN** neither the selected Sloth Note theme nor its native chrome follows
  that change.

#### Scenario: Legacy preferences

- **WHEN** an existing library contains `light`, `dark`, or `system` in
  `ui.theme`
- **THEN** it opens respectively in Eden White, Eden Green, or Eden White without
  requiring a SQLite migration.

#### Scenario: Unknown or removed theme

- **WHEN** the stored ID is empty, unknown, or no longer bundled
- **THEN** startup continues with Eden White and no unstyled workspace is shown.

#### Scenario: Preference read or native sync fails

- **WHEN** the theme preference cannot be read or Tauri cannot update native
  chrome
- **THEN** the library still opens, Eden White or the selected webview theme
  remains usable, and no theme failure blocks editing.
