# settings — Delta Spec

## ADDED Requirements

### Requirement: Settings surface

The system SHALL provide a Settings window or sheet with the sections General,
AI Provider, Prompts, Data, and About. Settings SHALL be keyboard-navigable and
SHALL apply changes without a restart.

#### Scenario: Open settings

- **WHEN** the user presses `⌘,`
- **THEN** Settings opens to the last visited section.

### Requirement: Provider configuration

The AI Provider section SHALL expose: provider (DeepSeek only in v1), base URL,
model name, API key state, Check Key, and Remove Key. The default base URL SHALL
be `https://api.deepseek.com` and the default model `deepseek-chat`.

#### Scenario: Change model

- **WHEN** the user changes the model name and saves
- **THEN** the next AI request uses the new model without a restart.

#### Scenario: Invalid base URL

- **WHEN** the base URL is not a valid `https://` or `http://` URL
- **THEN** Save is disabled and the field shows a validation message.

### Requirement: Keychain storage

The API key SHALL be stored in the macOS Keychain under service
`app.slothnote.desktop` and account `deepseek`. The key SHALL NOT be written to
SQLite, exported, logged, or returned to the frontend. The UI SHALL only receive
`hasKey` and a masked hint.

#### Scenario: Save key

- **WHEN** the user saves a key
- **THEN** it is written to the Keychain and the field is cleared; the UI shows
  "Key saved".

#### Scenario: Remove key

- **WHEN** the user removes the key
- **THEN** the Keychain item is deleted and AI actions become disabled.

#### Scenario: Keychain denied

- **WHEN** macOS denies Keychain access
- **THEN** the system reports the denial without exposing the key and leaves
  existing settings intact.

### Requirement: Connection test

The system SHALL provide a Check Key action that performs a minimal request and
reports success, an authentication failure, a network failure, or a provider
error with a redacted message.

#### Scenario: Valid key

- **WHEN** Check Key succeeds
- **THEN** the UI shows the provider and model that responded.

#### Scenario: Invalid key

- **WHEN** the provider returns 401
- **THEN** the UI shows "Invalid API key" and does not include the key or request
  headers.

### Requirement: Prompt editor

The Prompts section SHALL show the default review and refactor prompts, allow the
user to override each, and provide "Reset to default". Overrides SHALL be stored
in the `settings` table.

#### Scenario: Override

- **WHEN** the user edits and saves the review prompt
- **THEN** the next Review uses the override.

#### Scenario: Reset

- **WHEN** the user resets a prompt
- **THEN** the stored override is removed and the shipped default is used.

#### Scenario: Empty prompt

- **WHEN** the user attempts to save an empty prompt
- **THEN** Save is disabled with a validation message.

### Requirement: Data actions

The Data section SHALL show the library path, Open in Finder, Backup Now, Export
Library, Import Markdown, and Restore from Backup.

#### Scenario: Export

- **WHEN** the user chooses Export Library
- **THEN** a folder picker opens and a full Markdown export with manifest is
  written.

#### Scenario: Backup

- **WHEN** the user chooses Backup Now
- **THEN** a database backup and export archive are written immediately and the
  last-backup time updates.

#### Scenario: Restore

- **WHEN** the user chooses Restore from Backup
- **THEN** the system lists valid backups, asks for confirmation, creates a
  safety copy of the current database, and relaunches into the restored library.

### Requirement: Appearance

The General section SHALL offer System, Light, and Dark themes. The choice SHALL
persist and apply immediately.

#### Scenario: Persist theme

- **WHEN** the app restarts
- **THEN** the previously selected theme is active.

### Requirement: Missing AI configuration

When no key is configured, AI actions SHALL be disabled with an explanation and a
link to the AI Provider section.

#### Scenario: Disabled action

- **WHEN** the user hovers a disabled Review or Refactor button
- **THEN** a tooltip explains that an API key is required and how to add one.

### Requirement: No accounts or telemetry

Settings SHALL NOT include sign-in, accounts, subscriptions, analytics, or
telemetry controls in v1. The About section SHALL state that the app is
local-first, open source, and sends text only to the configured provider.

#### Scenario: About

- **WHEN** the user opens About
- **THEN** the version, license, and privacy statement are shown.

### Requirement: Provider extensibility

The frontend SHALL depend on a provider identifier and config, not on
DeepSeek-specific fields. Adding a provider SHALL require a new Rust
implementation and a settings entry, without changing the Review or Refactor
flows.

#### Scenario: Unknown provider

- **WHEN** the stored provider ID is not registered
- **THEN** AI actions are disabled and the UI asks the user to select a valid
  provider.
