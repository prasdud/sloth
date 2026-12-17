# AGENTS.md — Sloth Note

This file is the working contract for any AI coding agent in this repository.
Read it before touching code. For any frontend, UI, or CSS work, also read
[`.agents/skills/style/style.md`](.agents/skills/style/style.md) (the `style`
skill) and follow it before writing a single line of CSS. If something here
conflicts with `openspec/changes/v1-foundation/`, the OpenSpec change wins for
v1 scope and this file must be updated.

---

## 1. What we are building

**Sloth Note** is an open-source, local-first macOS writing app for people who
think by rambling.

The user dumps unstructured thoughts into a page, then explicitly runs one of
two editorial modes:

- **Review (passive)** — the AI adds margin comments anchored to the user's
  words: `inaccurate`, `off_topic`, `needs_source`, `weak_claim`. It never
  changes text.
- **Refactor (active)** — the AI reorders, groups, and cuts existing blocks to
  produce a proposed outline plus a separate cut pile. It may insert short
  structural labels (headings) of at most 6 words. It must never generate or
  rewrite prose.

The promise: **100% of the prose stays the user's.** The AI points, flags, and
reorganizes; it does not ghostwrite.

### Product pillars

1. **Zero AI slop.** No paraphrasing, no "improved" sentences, no chat pane.
2. **BYOK.** The user supplies their own API key (DeepSeek in v1). Keys live in
   the macOS Keychain. No subscriptions, no accounts, no telemetry.
3. **Local-first and open source.** MIT licensed. Notes live in a local library.
   Everything is exportable to Markdown at any time.
4. **Native speed.** Tauri v2 + SolidJS + a small Rust core. No Electron.
5. **Restraint.** It is a prose linter and refactoring tool, not Notion.

### What v1 is not

No databases/kanban views, no backlinks or graph, no plugins, no collaboration,
no real-time sync, no accounts, no mobile, no built-in speech-to-text, no image
embeds, no math, no footnotes, no AI chat, no AI-generated prose, no top tabs.

---

## 2. Locked decisions

| Area | Decision |
| --- | --- |
| Name | **Sloth Note** (bundle id provisional: `app.slothnote.desktop`) |
| Platform | macOS 13+, universal (Apple Silicon + Intel). Others later. |
| Shell | Tauri v2 (2.13.x) |
| Frontend | SolidJS + TypeScript (strict) + Tailwind CSS |
| Editor | Tiptap 3.35.x (ProseMirror), `@tiptap/markdown` for import/export |
| Storage | SQLite is the source of truth (rusqlite). Markdown is import/export. |
| Library | `~/Documents/Sloth Note/` by default; user can choose another folder |
| Document model | Tiptap/ProseMirror JSON with **persistent block IDs** |
| Page model | Tree via `parent_id`; drag any page into any page; no filesystem tree |
| Navigation | Sidebar tree only; no top tabs; one page open at a time |
| Versioning | Snapshot table; restore creates a new version |
| AI | DeepSeek (OpenAI-compatible) behind a Rust provider trait |
| AI output | Validated JSONL only; no free-form prose |
| Review | Non-mutating margin comments |
| Refactor | Previewed plan; apply as one undoable transaction |
| Export | One-way Markdown export + automatic backups |
| Distribution | Signed/notarized DMG on GitHub Releases; Homebrew cask `sloth-note` |

---

## 3. Architecture

```
┌─────────────────────────────────────────────────────────┐
│ SolidJS frontend                                        │
│  app shell · sidebar tree · settings · AI panels         │
│  └─ Tiptap editor (ProseMirror doc JSON)                 │
└───────────────┬─────────────────────────────────────────┘
                │ Tauri commands + channels (typed IPC)
┌───────────────▼─────────────────────────────────────────┐
│ Rust core (Tauri v2)                                    │
│  commands/  · db/ (rusqlite, single writer)              │
│  library/   · ai/ (provider trait + DeepSeek + SSE)      │
│  export/    · security/ (Keychain)                       │
└───────────────┬─────────────────────────────────────────┘
                │
      ~/Documents/Sloth Note/
        sloth-note.db     ← source of truth
        backups/          ← automatic backups
```

### Hard boundaries

- **The frontend never touches SQL, the network, or the Keychain.** It calls
  typed Tauri commands and listens on channels.
- **Rust owns the database.** One writer, WAL mode, batched transactions.
- **The database is the source of truth.** `markdown_cache` is derived and may
  be rebuilt from `doc_json`; never edit it directly.
- **Block IDs are persistent.** Every block node carries a `blockId` UUIDv7 in
  its attrs. It survives edits, moves, undo, save, and restore. If a block is
  duplicated, the copy gets a new ID.
- **Page IDs are persistent.** They are stored in the database, included in the
  export manifest, and written into exported Markdown frontmatter.
- **No dual-write authority.** Markdown files are exports, not a second source
  of truth.

### Data ownership

Default library layout:

```
~/Documents/Sloth Note/
  sloth-note.db
  backups/
    sloth-note-YYYY-MM-DD.db
    export-YYYY-MM-DD.zip
```

Users can open a different library folder. Export must always produce a
complete Markdown tree with frontmatter and a manifest, even if the database is
healthy.

---

## 4. AI rules (non-negotiable)

1. **The model never writes prose.** Its output is structured data only:
   comments, flags, labels, outline order, cut IDs.
2. **All model output is JSONL**, one object per line, validated line by line.
   Invalid lines are discarded and reported, never rendered.
3. **Unknown block IDs are rejected.** Every referenced block must exist in the
   snapshot sent to the model.
4. **Refactor invariant:** every block ID appears exactly once across the
   outline and the cut list. Missing or duplicate blocks invalidate the plan.
5. **Labels** are capped at 6 words, carry `source: ai`, and render as
   provisional (tinted, left rule) until accepted. Editing a label makes it the
   user's text. Rejecting removes it.
6. **Verbatim check:** every non-label block's text in the applied document must
   be byte-identical to its source text. If not, reject the plan.
7. **Cancel or failure changes nothing.** Partial comments may be kept; partial
   structural edits may not.
8. **No silent retries.** At most one retry on malformed output, surfaced to the
   user.
9. **No telemetry, no logging of page text, no logging of API keys.** Errors
   crossing IPC are redacted.
10. **Network access only to the configured provider base URL.** No analytics
    SDKs, no crash reporting, no update pings in v1.

Default prompts ship with the app and are stored in `src-tauri/prompts/`.
User edits are stored in the `settings` table with a "reset to default" action.

---

## 5. Repository layout (target)

```
AGENTS.md
openspec/
  project.md
  specs/                      # current truth, populated on archive
  changes/v1-foundation/      # the v1 proposal, design, tasks, delta specs
src/                          # SolidJS
  app/                        # shell, routing, keyboard, theme
  pages/                      # sidebar tree, page CRUD, quick switcher
  editor/                     # Tiptap setup, schema, block IDs, slash menu
  ai/                         # review/refactor panels, plan preview, apply
  settings/                   # provider, keychain UI, prompt editor, data
  ui/                         # shared primitives, icons, layout
  lib/                        # typed IPC wrappers, stores, errors
src-tauri/
  src/
    commands/                 # thin Tauri command layer
    db/                       # connection, migrations, repositories
    library/                  # pages, tree, versions, annotations, cuts
    ai/                       # provider trait, deepseek.rs, jsonl validation
    export/                   # markdown export, backups
    security/                 # Keychain
  migrations/
  prompts/                    # default review/refactor prompts
  capabilities/
  tauri.conf.json
```

Keep feature code inside its feature folder. Cross-feature code goes in `lib/`
or `ui/`. Do not create a `utils/` dumping ground.

---

## 6. Commands

Available after Phase 0. Until then, these are the intended entry points:

```bash
pnpm install
pnpm tauri dev
pnpm test            # Vitest
pnpm lint
pnpm typecheck
cargo fmt --check
cargo clippy -- -D warnings
cargo test
pnpm tauri build
```

CI runs on macOS: typecheck, lint, unit tests, Rust fmt/clippy/test, and a
production build smoke check.

---

## 7. How to work (phase discipline)

v1 is built in phases defined in
`openspec/changes/v1-foundation/tasks.md`.

**Rules:**

1. Work on **one phase at a time**, in order. Do not start Phase N+1 until the
   exit criteria of Phase N are met.
2. Before coding a phase, read its delta specs under
   `openspec/changes/v1-foundation/specs/`.
3. Tick tasks in `tasks.md` as you complete them. Add newly discovered tasks
   there rather than inventing scope.
4. If a requirement is ambiguous, update the spec first, then implement.
5. One phase per pull request. Keep PRs reviewable.
6. Every behavior change needs a test at the lowest useful level:
   - Rust: unit/integration tests against a temp SQLite database.
   - TypeScript: Vitest for validators and stores.
   - Markdown: golden-file round-trip corpus.
   - AI: recorded JSONL fixtures; never call a live provider in CI.
7. Do not add a dependency without stating why in the PR and checking bundle
   size/license. Prefer the platform, the standard library, and existing deps.
8. Do not build speculative abstractions for v2. Keep seams (repository traits,
   provider traits, export) clean, but do not implement sync, accounts,
   collaboration, plugins, or attachments.
9. Performance budgets are gates, not aspirations. Re-measure in the phase that
   touches the hot path.

### Definition of done for a phase

- All tasks checked.
- Tests pass locally and in CI.
- No `TODO` handling required product behavior.
- No API key or page text in logs.
- The app builds and the phase's manual smoke checklist passes.
- `openspec/changes/v1-foundation/tasks.md` updated.

---

## 8. Performance budgets

Measured on an Apple Silicon Mac, release build:

| Metric | Budget |
| --- | --- |
| Cold start to interactive | ≤ 2.0 s |
| Open a 5k-word page | ≤ 300 ms |
| Keystroke p95 at 25k words | ≤ 16 ms |
| Autosave write | ≤ 50 ms |
| Idle RSS | ≤ 250 MB |
| DMG size | ≤ 30 MB |

Phase 0 records baselines. If a budget is impossible, propose an amendment in
the spec rather than silently missing it.

---

## 9. Code conventions

- TypeScript: strict, no `any` in public APIs, discriminated unions for IPC
  payloads and AI events. Validate all data crossing the Rust boundary.
- Rust: `rustfmt`, `clippy -D warnings`, `thiserror` for domain errors, no
  `unwrap()` on user data paths.
- SQL: parameterized queries only. Migrations are append-only and versioned.
- Reactivity: Solid signals/stores. No global state library. Do not re-render
  the editor tree on unrelated state changes.
- Styling: Tailwind utilities plus a small set of design tokens. No component
  library by default. Read `.agents/skills/style/style.md` before writing or
  reviewing UI/CSS changes.
- Naming: `snake_case` in Rust/SQL, `camelCase` in TS, `PascalCase` components.
- Dates: ISO-8601 UTC strings in the database; localize in the UI.
- IDs: UUIDv7 strings.

---

## 10. Decision log (append-only)

| Date | Decision | Rationale |
| --- | --- | --- |
| 2026-12-04 | SQLite is the source of truth; Markdown is export/import | Block-level AI operations, versioning, and future sync need structured IDs; export preserves ownership |
| 2026-12-04 | Persistent block IDs in the document | Flags, comments, and refactors must survive edits and restarts |
| 2026-12-04 | Sidebar tree only, no top tabs | Lower state complexity; page tree is the primary navigation |
| 2026-12-04 | DeepSeek first behind a provider trait | User's choice; OpenAI-compatible and easy to extend |
| 2026-12-04 | Name `Sloth Note`, cask `sloth-note` | `sloth` cask is taken by an existing macOS app |
| 2026-12-04 | No attachments/images in v1 | Keep the first release focused on prose |
| 2026-12-04 | No sync/accounts/collaboration in v1 | Schema carries IDs and revisions, but no server work |
| 2026-12-18 | Named file-based themes with Eden White default; no follow-system | One CSS file per palette in `src/app/themes/` owns its values; filenames are stable IDs; legacy preferences resolve without migration |

Add new decisions here when they change product behavior. Do not rewrite old
rows.
