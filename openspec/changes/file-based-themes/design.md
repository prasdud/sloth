# file-based-themes — Design

## 1. Architecture

```text
src/
  main.tsx                  # apply the default before first render
  app/
    app.css                 # semantic token registration + global styles only
    theme.ts                # resolve/apply preferences and native appearance
    themes/
      index.ts              # automatic discovery and metadata derivation
      eden-white.css        # current light values; default theme
      eden-green.css        # current dark values
  settings/
    Settings.tsx            # Themes tab generated from discovered metadata
```

The frontend remains the owner of appearance state. Rust continues to provide
only the generic per-library settings get/set commands. Theme definitions are
bundled source assets, not files read from a library or from arbitrary locations
on disk.

## 2. Token ownership and theme-file contract

`app.css` retains the public semantic token names used by Tailwind utilities and
component CSS. It maps those names to per-theme custom properties and contains no
literal palette values. Existing component CSS continues to consume the public
names, so extracting a palette does not require component rewrites.

Every theme defines the complete contract:

- surfaces and text: `canvas`, `surface`, `surface-subtle`, `ink`, `ink-muted`,
  `line`;
- accent: `accent`, `accent-contrast`;
- scrollbars: `scrollbar`, `scrollbar-hover`, `scrollbar-active`;
- semantics: `positive`, `warning`, `danger`, `danger-contrast`;
- overlays: `scrim`.

The new `scrim` token has the same effective black/30 value currently supplied
by `bg-black/30` in the shared modal. Both initial themes therefore preserve the
existing overlay appearance while allowing future palettes to control it.

Each theme file also declares exactly one native color scheme: `light` or `dark`.
Theme IDs use lower kebab-case, and the filename must match the theme's
`data-theme` selector.

Eden White is the default CSS cascade:

- its base `:root` rule supplies colors before any preference loads and during
  onboarding;
- its explicit `:root[data-theme="eden-white"]` rule selects it deliberately;
- Eden Green and later themes use explicit `:root[data-theme="<id>"]` rules.

There is no `prefers-color-scheme` media query in the color system. Explicit
selectors are specific enough to override the default root palette regardless of
CSS discovery order.

The initial theme files copy every OKLCH value verbatim from `app.css`. The only
added token is the visually equivalent modal scrim.

## 3. Automatic discovery and metadata

`src/app/themes/index.ts` eagerly imports `./*.css` using Vite's glob-import
support. Importing the CSS bundles every theme, while the glob keys provide the
metadata source.

For each file:

1. strip the path and `.css` suffix to obtain the stable ID;
2. require lower kebab-case and reject duplicate IDs;
3. derive the label by splitting on hyphens and capitalizing each word;
4. expose `{ id, label }` to Settings and theme resolution.

Themes are sorted deterministically by label. Eden White remains the default
through preference resolution, not through a special Settings option. Adding a
valid file requires no edit to `index.ts`, `theme.ts`, `app.css`, Settings, or
Rust.

Repository tests import the same files as raw text and assert that each file:

- uses the selector matching its filename;
- declares `color-scheme: light` or `color-scheme: dark`;
- defines every required token exactly once;
- contains no additional palette token requirements.

An incomplete theme fails the contract test rather than silently shipping with
missing colors.

## 4. Preference resolution

`ui.theme` remains a string. Resolution happens in the frontend before applying
the preference:

| Stored value | Resolved ID |
| --- | --- |
| missing or empty | `eden-white` |
| `light` | `eden-white` |
| `dark` | `eden-green` |
| `system` | `eden-white` |
| a discovered theme ID | that ID |
| unknown or removed theme ID | `eden-white` |

Legacy and unknown values are normalized at read/apply time; startup does not
need to write to SQLite. The next explicit user selection saves the canonical
ID. This preserves existing installs without a migration and keeps startup
read-only apart from existing library behavior.

Once resolved, `applyWindowTheme` sets `document.documentElement.dataset.theme`
to the canonical ID. It never writes `system` as an active theme.

## 5. Startup and native window behavior

Before the first frontend render, the app applies Eden White. This gives the
opening screen, onboarding, and native window a deterministic light appearance
when no library preference is available.

After a healthy library loads, the app reads `ui.theme` and applies the resolved
preference before exposing `Workspace`, preserving the current no-theme-flash
boundary for the writing surface. Theme-loading failure remains cosmetic and
uses Eden White rather than blocking the library.

For every concrete theme, native synchronization is explicit:

1. apply the theme selector;
2. read the active root's computed `color-scheme`;
3. call Tauri `setTheme("light")` or `setTheme("dark")` accordingly.

Normal operation no longer calls `setTheme(null)`. Failure to update native
chrome remains non-blocking; webview tokens still apply. macOS appearance
changes have no listener and no effect on either the selected palette or native
theme.

## 6. Settings UX

Settings gains a **Themes** tab between **General** and **AI Provider**. General
retains the library information and privacy copy; the old three-way theme control
is removed.

The Themes tab contains a radio-card group and live palette preview:

- every option comes from the discovered theme registry;
- the two initial options are Eden Green and Eden White in deterministic label
  order;
- there is no System option and no separate light/dark segmented control;
- hovering an option previews its palette without changing the active or saved
  theme;
- clicking or arrow-navigating applies the theme immediately and saves its ID
  through `api.settingsSet("ui.theme", id)`.

The radio group supports arrow keys, Home, End, and roving tabindex. Palette
metadata is parsed from the same bundled CSS so adding a theme still requires
only one file. Custom color editing remains deliberately excluded.

## 7. Persistence and failures

There is no schema or IPC change. Preferences remain per library:

- opening a library without `ui.theme` uses Eden White;
- restarting restores that library's last valid selection;
- another library has its own selection or default;
- an unknown ID cannot strand the UI on an unstyled theme.

Selection is optimistic, matching current behavior: the session updates
immediately, and a failed settings write does not disrupt editing. A later
launch uses the last successfully stored value. No theme text or color values
are logged.

## 8. Verification

Automated coverage includes:

- registry discovery, filename-to-ID/label conversion, deterministic ordering,
  and rejection of invalid IDs;
- complete theme contracts and exact Eden White/Eden Green palette values;
- legacy, missing, and unknown preference resolution;
- root dataset updates and native `light`/`dark` mapping for every theme;
- no System option in Settings and immediate persistence of a named selection;
- Themes tab keyboard navigation;
- stored-theme application before `Workspace` mounts;
- onboarding remaining independent of library settings.

Manual smoke checks compare both extracted palettes with the previous UI,
verify native title-bar colors, restart two libraries with different selections,
change macOS appearance to confirm nothing changes, and temporarily add one
valid theme file to prove one-file registration before removing it.

Theme discovery runs only at module initialization. Applying a theme changes
root CSS properties and does not rerender the editor document or enter the
keystroke/autosave path. No dependency, network request, or material bundle-size
increase is expected beyond the two small extracted stylesheets and registry.
