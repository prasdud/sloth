# file-based-themes — Eden themes and one-file theme definitions

## Why

Sloth Note currently duplicates its light and dark palettes across the Tailwind
theme declaration, explicit theme selectors, and a system-appearance media
query. Adding a palette also requires changes to the global stylesheet, theme
application code, and Settings. The follow-system preference couples color
selection to macOS instead of letting the user choose a named appearance
directly.

The theme layer should have one owner per palette and one shared semantic token
contract. A developer should be able to add one theme file and have that theme
appear in Settings without editing a registry or UI component.

## What Changes

- Extract the current light palette into **Eden White** (`eden-white`) and the
  current dark palette into **Eden Green** (`eden-green`) without changing their
  color values.
- Remove **System** as a color preference. Sloth Note no longer changes its
  selected palette when the macOS appearance changes.
- Use **Eden White** for fresh libraries, onboarding, missing preferences, the
  legacy `system` value, and unknown theme IDs.
- Add a dedicated **Settings → Themes** section containing every discovered
  named theme. Selection applies immediately and persists per library.
- Define each bundled theme in exactly one CSS file under `src/app/themes/`.
  Discover those files automatically; no central theme list or Settings edit is
  required when adding another theme.
- Keep shared semantic tokens in the global stylesheet, but move all literal
  palette values into theme files. Include the modal scrim in the token contract
  without changing its current appearance.
- Map each theme's declared `color-scheme` to Tauri's native light or dark window
  appearance so custom themes do not silently fall back to following macOS.
- Resolve legacy `light` and `dark` preferences to Eden White and Eden Green.
  No SQLite schema or backend migration is required.

This change supersedes the theme-specific requirements in `v1-foundation`. It
adds the mechanism for additional bundled themes but ships only Eden White and
Eden Green.

## Locked Decisions

| Decision | Choice |
| --- | --- |
| Initial themes | Eden White (current light palette), Eden Green (current dark palette) |
| Theme IDs | `eden-white`, `eden-green`; filenames are stable persisted IDs |
| Default | Eden White, including onboarding and first launch |
| Follow system | Removed; OS appearance changes do not recolor the app |
| Definition format | One CSS file per theme in `src/app/themes/` |
| Discovery | Automatic at frontend build/dev-module loading through Vite glob imports |
| Display labels | Derived from kebab-case filenames (`eden-white` → `Eden White`) |
| Native window | Explicit `light` or `dark`, derived from the active theme's `color-scheme` |
| Persistence | Existing per-library `settings` row with key `ui.theme` |
| Legacy values | `light` → Eden White; `dark` → Eden Green; `system` → Eden White |
| Unknown values | Resolve to Eden White without blocking startup |
| New dependencies | None |

## Scope

### In scope

- Theme token extraction and removal of duplicate palette declarations.
- One-file theme discovery, naming, ordering, and contract validation.
- Eden White and Eden Green definitions using the exact existing color values.
- A Themes settings section generated from discovered themes.
- Startup, native-window, legacy-preference, and unknown-preference behavior.
- Unit/component tests, stylesheet contract tests, and manual visual smoke checks.
- Developer documentation for adding a bundled theme.

### Out of scope

- Shipping a third palette.
- A follow-system option or reacting to `prefers-color-scheme` changes.
- Runtime user theme imports, theme installation, or theme marketplaces.
- A visual color picker or custom theme editor in Settings.
- Per-theme fonts, spacing, radii, layout, or component overrides.
- Moving preferences out of the library database or synchronizing them.
- Rust, SQLite schema, IPC, or Keychain changes.

## Impact

- Frontend theme code moves from `src/app/app.css` and `src/app/theme.ts` into a
  small shared runtime plus `src/app/themes/`.
- `src/app/App.tsx`, `src/main.tsx`, `src/settings/Settings.tsx`, and their tests
  change; existing editor and UI components continue consuming semantic tokens.
- The `themes`, `settings`, and `app-shell` capabilities receive spec deltas.
- No backend behavior, document data, AI behavior, network access, or persistence
  schema changes.

## Success Criteria

1. Eden White and Eden Green are visually equivalent to the previous light and
   dark palettes.
2. Settings → Themes lists only named themes, with no System option.
3. Changing themes updates the webview and native window immediately and survives
   restart in the same library.
4. Changing macOS appearance never changes the selected Sloth Note theme.
5. A valid additional CSS theme file appears in Settings and works without any
   registry, Settings, or persistence-code edit.
6. Existing `light`, `dark`, and `system` preferences resolve predictably, and an
   unknown preference cannot prevent the app from opening.
7. Theme contract tests catch incomplete palettes, and the normal frontend CI
   checks pass.
