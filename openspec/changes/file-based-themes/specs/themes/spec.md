# themes — Delta Spec

## ADDED Requirements

### Requirement: One-file theme definitions

Each bundled theme SHALL be defined by exactly one lower-kebab-case CSS file in
`src/app/themes/`. The filename without `.css` SHALL be its stable theme ID and
SHALL determine its user-facing label by capitalizing hyphen-separated words.
All theme files SHALL be discovered and bundled automatically. Adding a valid
theme file SHALL require no edit to a central registry, Settings, global CSS, or
persistence code.

#### Scenario: Initial themes

- **WHEN** the theme registry loads
- **THEN** it discovers `eden-white.css` as `eden-white` / "Eden White" and
  `eden-green.css` as `eden-green` / "Eden Green" in deterministic order.

#### Scenario: Add a bundled theme

- **WHEN** a developer adds a valid `warm-paper.css` definition
- **THEN** `warm-paper` / "Warm Paper" becomes available for selection without
  editing the registry, Settings, global CSS, or Rust code.

#### Scenario: Invalid filename

- **WHEN** a theme filename is not lower kebab-case or duplicates another ID
- **THEN** theme contract validation rejects it.

### Requirement: Complete semantic token contract

Every theme SHALL define the complete shared token contract for surfaces, text,
accents, scrollbars, semantic states, and the modal scrim, plus exactly one
`color-scheme` value of `light` or `dark`. Global CSS SHALL register the semantic
tokens but SHALL NOT contain a duplicate literal palette. Existing components
SHALL continue consuming semantic tokens rather than theme-specific colors.

#### Scenario: Extracted Eden White palette

- **WHEN** Eden White is active
- **THEN** every existing surface, ink, line, accent, scrollbar, and semantic
  color equals the former light value and the modal scrim retains its former
  black/30 appearance.

#### Scenario: Extracted Eden Green palette

- **WHEN** Eden Green is active
- **THEN** every existing surface, ink, line, accent, scrollbar, and semantic
  color equals the former dark value and the modal scrim retains its former
  black/30 appearance.

#### Scenario: Incomplete theme

- **WHEN** a theme omits a required token, declares an invalid color scheme, or
  uses a selector that does not match its filename
- **THEN** the theme contract tests fail and the incomplete theme is not accepted
  as shippable.

### Requirement: Theme definitions are bundled and deterministic

Theme discovery SHALL occur at frontend module initialization and SHALL NOT read
arbitrary files, access the network, or run during editing. Theme files SHALL NOT
override component layout, typography, spacing, animation, or editor behavior.

#### Scenario: Typing with themes installed

- **WHEN** the user types in the editor
- **THEN** no theme discovery, palette validation, or preference storage work
  runs on the keystroke path.

#### Scenario: Additional bundled theme size

- **WHEN** an additional valid theme is bundled
- **THEN** its runtime cost is limited to its stylesheet and discovered metadata;
  no provider, plugin, filesystem, or network capability is added.
