# Themes

Sloth Note ships named, file-based color themes. Eden White is the default and
Eden Green is the dark palette. There is no follow-system option; the app keeps
the chosen theme regardless of macOS appearance changes.

## Adding a bundled theme

1. Create one CSS file in `src/app/themes/`. The filename is the stable theme ID
   and must be lower kebab-case, for example `warm-paper.css` for `warm-paper`
   ("Warm Paper"). The display label is derived automatically.
2. Use the explicit selector matching the filename as a root selector, declare
   exactly one `color-scheme` (`light` or `dark`), and define every required
   `--theme-*` token exactly once.
3. Run `pnpm test`. The test suite discovers the new file automatically, validates
   the contract, and checks that it appears in Settings.

No registry, Settings, `app.css`, persistence, or Rust edit is needed.

```css
:root[data-theme="warm-paper"] {
  color-scheme: light;
  --theme-canvas: /* ... */;
  --theme-surface: /* ... */;
  --theme-surface-subtle: /* ... */;
  --theme-ink: /* ... */;
  --theme-ink-muted: /* ... */;
  --theme-line: /* ... */;
  --theme-accent: /* ... */;
  --theme-accent-contrast: /* ... */;
  --theme-scrollbar: /* ... */;
  --theme-scrollbar-hover: /* ... */;
  --theme-scrollbar-active: /* ... */;
  --theme-positive: /* ... */;
  --theme-warning: /* ... */;
  --theme-danger: /* ... */;
  --theme-danger-contrast: /* ... */;
  --theme-scrim: /* ... */;
}
```

The default theme, `eden-white.css`, must also include `:root` alongside its
explicit selector so it supplies colors before a preference is read and during
onboarding. Theme files only define palette tokens and `color-scheme`; layout,
typography, spacing, animation, and editor behavior stay in global CSS.

`src/app/app.css` maps the public semantic tokens (`--color-*`) to the active
theme's `--theme-*` variables. Components consume those public semantic tokens.
Theme discovery runs once at module initialization through Vite glob imports;
theme files are bundled source, never loaded from disk or the network.

## Preferences

`ui.theme` stores the canonical theme ID per library. Legacy values resolve
without a database migration: `light` → `eden-white`, `dark` → `eden-green`,
and `system` → `eden-white`. Missing, empty, unknown, or removed IDs also fall
back to `eden-white`.

The active theme's computed `color-scheme` drives the native Tauri window theme
explicitly as `light` or `dark`.
