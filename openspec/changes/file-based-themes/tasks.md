# file-based-themes — Tasks

Legend: `- [ ]` not started · `- [x]` done.

Work one phase at a time. This change implements only Eden White and Eden Green;
a temporary additional theme used for discovery verification must not ship.

---

## Phase 1 — Theme foundation

- [x] Draft the proposal, design, tasks, and `themes`/`settings`/`app-shell`
      delta specs; lock Eden White as the default and remove follow-system.
- [x] Add the shared theme-definition contract and automatic CSS discovery under
      `src/app/themes/`, including filename validation, label derivation, and
      deterministic ordering.
- [x] Extract the current light values verbatim into `eden-white.css` and dark
      values into `eden-green.css`; make Eden White the root default.
- [x] Reduce `app.css` to semantic token registration and global styles, removing
      duplicate light/dark values and the `prefers-color-scheme` palette query.
- [x] Add the semantic scrim token and replace the modal's fixed black/30 utility
      without changing its rendered appearance.
- [x] Add theme contract tests: complete token sets, matching selectors and
      filenames, valid `color-scheme`, unique IDs, and exact initial palettes.

## Phase 2 — Selection, startup, and persistence

- [x] Generalize `applyWindowTheme` to resolve discovered IDs, legacy values,
      missing values, and unknown IDs according to the design.
- [x] Apply Eden White before first render and the stored per-library preference
      before `Workspace`; remove all follow-system behavior.
- [x] Map the active theme's computed `color-scheme` to Tauri `light`/`dark` for
      every theme, retaining non-blocking native-sync failure behavior.
- [x] Add Settings → Themes between General and AI Provider; populate its
      keyboard-accessible select entirely from discovered themes and remove the
      General theme control and System option.
- [x] Save canonical IDs through the existing `ui.theme` commands; keep
      read-time legacy normalization and per-library persistence without a
      database migration.
- [x] Add tests for preference resolution, native mapping, startup ordering,
      onboarding defaults, Settings options/selection/persistence, and tab
      keyboard navigation.

## Phase 3 — Documentation and verification

- [x] Document the one-file theme contract and development workflow; update the
      `AGENTS.md` decision log and affected handoff/project documentation.
- [x] Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build`; run Rust
      formatting, Clippy, and tests as the repository release gate requires.
- [ ] Manually compare Eden White and Eden Green with the previous light/dark UI,
      including editor decorations, scrollbars, modal scrims, and native chrome.
- [ ] Verify restart persistence with different selections in two libraries and
      confirm macOS appearance changes have no effect.
- [ ] Temporarily add one valid CSS theme and confirm it appears and applies with
      no registry, Settings, or backend edit; remove it before completion.
- [x] Confirm no third theme, runtime import UI, theme editor, new dependency, or
      new network/filesystem capability was added.
