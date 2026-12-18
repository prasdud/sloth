# Changelog

All notable changes to Sloth Note are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and GitHub release
notes are generated from the matching version section.

## [Unreleased]

## [2.1.1] - 2026-12-18

Sloth Note v2.1.1 adds an unfocused window blur mask so the app stays easy to
identify in macOS Mission Control and background tiles.

### Added

- **Unfocused window icon mask:** smoothly blurs the workspace when Sloth Note
  loses focus and centers the 288 px Sloth Note app icon on top, fading back to
  the page on focus while preserving cursor and selection state.

### Verification

- 255 frontend tests across 42 files passed.
- TypeScript, ESLint, Prettier, and the production frontend build passed.

### Distribution

- No signed or notarized DMG is attached; Apple Developer signing/notarization
  and distribution artifacts remain release follow-up work.

## [2.1] - 2026-12-18

Sloth Note v2.1 adds interactive theme previews and a third bundled palette.

### Added

- **Vibecoded Purple:** a dark purple theme available through the same one-file
  discovery and per-library persistence as the Eden themes.
- Interactive theme cards with keyboard-accessible radio selection.
- Live workspace and palette previews, including hover previews that do not
  change the active or saved theme.
- Palette metadata derived from the same bundled CSS files, preserving the
  one-file theme contract.

### Verification

- 254 frontend tests across 42 files passed.
- TypeScript, ESLint, Prettier, and the production frontend build passed.
- Vibecoded Purple text, accent, and semantic color contrast was checked against
  its surfaces.

### Distribution

- No signed or notarized DMG is attached; Apple Developer signing/notarization
  and distribution artifacts remain release follow-up work.

## [2.0] - 2026-12-17

Sloth Note v2.0 introduces named file-based themes and a more polished native
writing workspace.

### Added

- **Eden White and Eden Green:** the existing light and dark palettes are now
  named themes, preserved exactly and remembered per library.
- **Extensible themes:** add one CSS file under `src/app/themes/` to bundle and
  expose a new theme without registry, Settings, persistence, or Rust changes.
- **Refined workspace:** native title bar, breadcrumbs, centered page heading,
  streamlined controls, icon-only sidebar utilities, and smoother sidebar
  behavior.
- **Editor polish:** themed thin scrollbars, an auto-fading writing scrollbar,
  cleaner slash commands, and drag-handle behavior that stays out of the way
  during scrolling and layout changes.

### Changed

- **Explicit appearance:** follow-system has been removed. The selected theme
  stays fixed across macOS appearance changes, and native window chrome follows
  the theme's declared light/dark scheme.

### Verification

- 252 frontend tests across 42 files passed.
- 120 Rust tests passed; 1 performance test remains intentionally ignored.
- TypeScript, ESLint, Prettier, production frontend build, Rust formatting, and
  Clippy passed.
- PR #22 CI and GitGuardian checks passed.

### Links and distribution

- Theme implementation PR: https://github.com/prasdud/sloth/pull/22
- Full comparison: https://github.com/prasdud/sloth/compare/v1.0...v2.0
- Manual macOS visual/native-chrome theme smoke checks remain documented in PR
  #22.
- No signed or notarized DMG is attached; Apple Developer signing/notarization
  and distribution artifacts remain release follow-up work.

## [1.0] - 2026-12-16

Sloth Note v1.0 delivers the complete 65-item responsive UI/UX overhaul while
preserving the existing document, storage, and AI behavior.

### Added

- Coherent light/dark design system and accessible shared controls.
- Responsive workspace, resizable panels, and compact drawers.
- Refined editor, floating controls, sidebar, Review, Refactor, and History.
- Modern Settings, Onboarding, and Quick Switcher.

### Verification

- 222 frontend tests and 120 Rust tests passed.
- Production Tauri build succeeded.
- Runtime performance was effectively neutral.
- Release DMG measured 6.52 MiB.

### Links and distribution

- PR: https://github.com/prasdud/sloth/pull/21
- Session notes:
  https://github.com/prasdud/sloth/blob/main/docs/session-notes-2026-12-17.md
- Apple Developer signing/notarization, universal binaries, and clean-Mac
  distribution checks remain release follow-up work.

[Unreleased]: https://github.com/prasdud/sloth/compare/v2.1.1...HEAD
[2.1.1]: https://github.com/prasdud/sloth/compare/v2.1...v2.1.1
[2.1]: https://github.com/prasdud/sloth/compare/v2.0...v2.1
[2.0]: https://github.com/prasdud/sloth/compare/v1.0...v2.0
[1.0]: https://github.com/prasdud/sloth/releases/tag/v1.0
