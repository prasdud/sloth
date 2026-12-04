# v1-foundation — Design

## 1. Architecture

```
SolidJS (WebView)
  app shell ── sidebar ── editor (Tiptap) ── AI panels ── settings
        │
        │ typed Tauri commands + channels
        ▼
Rust core
  commands/   thin IPC surface, validation at the boundary
  db/         rusqlite connection, migrations, repositories
  library/    pages, tree, versions, annotations, cuts
  ai/         LlmProvider trait, deepseek.rs, SSE, JSONL framing
  export/     markdown export, backup scheduler
  security/   macOS Keychain
        │
        ▼
~/Documents/Sloth Note/
  sloth-note.db
  backups/
```

The frontend owns the editor document and AI plan validation (it has the
ProseMirror schema and block index). Rust owns persistence, networking, and
secrets. This split keeps the Rust layer small and testable while keeping
schema-aware operations where the schema lives.

## 2. Process boundaries

| Concern | Owner |
| --- | --- |
| Document state, transactions, undo | Frontend (Tiptap) |
| JSONL semantic validation (IDs, invariants) | Frontend |
| JSON syntax and size limits | Rust |
| SQLite reads/writes, migrations, FTS | Rust |
| LLM HTTP/SSE streaming | Rust |
| API keys | Rust + Keychain |
| Markdown serialization | Frontend (`@tiptap/markdown`) |
| Export files and backups | Rust |
| Prompt defaults | Rust (`include_str!`) |
| Prompt overrides | `settings` table |

All IPC payloads are typed, versioned serde structs. No raw SQL, URLs, or keys
cross into the frontend.

## 3. Data model

SQLite, WAL mode, foreign keys on, one writer connection owned by Rust.

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

CREATE TABLE schema_migrations (
  version     INTEGER PRIMARY KEY,
  applied_at  TEXT NOT NULL
);

CREATE TABLE pages (
  id             TEXT PRIMARY KEY,                 -- UUIDv7
  parent_id      TEXT REFERENCES pages(id) ON DELETE CASCADE,
  position       TEXT NOT NULL,                    -- fractional index
  title          TEXT NOT NULL,
  doc_json       TEXT NOT NULL,                    -- ProseMirror JSON
  markdown_cache TEXT NOT NULL DEFAULT '',         -- derived, never edited
  created_at     TEXT NOT NULL,                    -- ISO-8601 UTC
  updated_at     TEXT NOT NULL,
  rev            INTEGER NOT NULL DEFAULT 1,
  deleted_at     TEXT
);

CREATE INDEX pages_parent_position ON pages(parent_id, position)
  WHERE deleted_at IS NULL;
CREATE INDEX pages_updated ON pages(updated_at)
  WHERE deleted_at IS NULL;

CREATE TABLE page_versions (
  id          TEXT PRIMARY KEY,
  page_id     TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  doc_json    TEXT NOT NULL,
  source      TEXT NOT NULL CHECK (source IN
                ('autosave','manual','ai_apply','restore','import')),
  created_at  TEXT NOT NULL,
  size_bytes  INTEGER NOT NULL
);

CREATE INDEX page_versions_page_created
  ON page_versions(page_id, created_at DESC);

CREATE TABLE annotations (
  id          TEXT PRIMARY KEY,
  page_id     TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  block_id    TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('comment','flag')),
  role        TEXT NOT NULL,
  reason      TEXT NOT NULL,
  quote       TEXT NOT NULL DEFAULT '',
  prefix      TEXT NOT NULL DEFAULT '',
  suffix      TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL CHECK (status IN
                ('open','resolved','dismissed','orphaned')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX annotations_page_status ON annotations(page_id, status);

CREATE TABLE cut_blocks (
  id               TEXT PRIMARY KEY,
  page_id          TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  block_json       TEXT NOT NULL,
  source_version   TEXT,
  original_position TEXT,
  created_at       TEXT NOT NULL,
  restored_at      TEXT
);

CREATE INDEX cut_blocks_page ON cut_blocks(page_id, created_at DESC);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE VIRTUAL TABLE pages_fts USING fts5(
  page_id UNINDEXED,
  title,
  body,
  tokenize = 'unicode61'
);
```

Rules:

- `doc_json` is authoritative. `markdown_cache` is written on every save from
  the frontend serializer and may be rebuilt by re-serializing `doc_json`.
- Soft delete uses `deleted_at`; the page tree excludes deleted rows. Purge is
  explicit. FTS rows are removed on soft delete and restored on undelete.
- `position` uses fractional indexing (e.g. `a0`, `a0V`, `a1`) so a drag updates
  one row instead of renumbering siblings.
- `rev` increments on every successful save; writes carry the expected `rev` and
  are rejected on mismatch (single-window guard against stale writes).
- No attachments table in v1.

## 4. Document model

- ProseMirror JSON is stored as text in `pages.doc_json`.
- Block nodes: `paragraph`, `heading`, `blockquote`, `codeBlock`, `bulletList`,
  `orderedList`, `listItem`, `table`, `tableRow`, `tableCell`, `horizontalRule`.
- Every block node carries `attrs.blockId` (UUIDv7). Inline text nodes do not.
- An ID extension assigns IDs to nodes missing one and never rewrites existing
  ones. Paste and duplication create new IDs for copied blocks.
- Inline marks: `bold`, `italic`, `strike`, `code`, `link`.
- A provisional label is a `heading` node with `attrs.source = "ai"` and
  `attrs.provisional = true`. It renders with a tint and left rule. Accepting
  clears the attrs; rejecting deletes the node; editing clears the attrs and
  makes the text the user's.
- v1 does not nest blocks inside blocks. The Refactor outline is a flat ordered
  sequence with label headings. Page nesting is a separate tree concept.
- Block IDs are included in every AI payload and every export manifest, so
  comments and cuts can be re-anchored after import.

## 5. Page tree

- `parent_id` + `position` form the tree. Dragging a page updates `parent_id`
  and `position` in one transaction.
- Invariants: no cycles, no orphan parent, parent must not be deleted.
- Deleting a page with children requires an explicit choice: move children up,
  or delete the subtree (soft delete).
- Renaming changes `title` only. Titles are not unique; export resolves filename
  collisions with ` (2)`, ` (3)`.
- The tree is not mirrored to the filesystem.

## 6. Autosave and save path

1. Editor change → debounce 500 ms → flush on blur, page switch, AI trigger, and
   window close.
2. Frontend sends `{pageId, expectedRev, docJson, markdown}`.
3. Rust validates size, parses JSON to confirm it is an object, checks `rev`,
   updates `pages`, appends an hourly autosave version when due, updates FTS, all
   in one transaction.
4. On success Rust returns the new `rev` and `updated_at`.
5. On `rev` mismatch: reject, return the current `rev`, and show a non-blocking
   conflict banner. v1 has one window, so this indicates a bug or an external
   process; never overwrite.

The UI shows `Saved`, `Saving…`, or `Save failed` with retry. No modal on
autosave failure.

## 7. AI provider

```rust
#[async_trait]
pub trait LlmProvider: Send + Sync {
    fn id(&self) -> &'static str;
    async fn stream_chat(
        &self,
        request: ChatRequest,
        tx: Channel<AiEvent>,
        cancel: CancellationToken,
    ) -> Result<(), AiError>;
}
```

- `deepseek.rs` implements the OpenAI-compatible `/chat/completions` endpoint
  with `stream: true`.
- Default base URL `https://api.deepseek.com`; editable for local/proxy
  endpoints.
- Default model `deepseek-chat`.
- API key is fetched from the Keychain on every request; never cached in the
  frontend, never written to SQLite, never logged.
- Request settings: temperature 0.3, max output 4,096 tokens, 60 s timeout,
  one retry on malformed output.
- Events: `Started`, `Line(String)`, `Finished`, `Failed`, `Cancelled`.
- Rust enforces a maximum line size (8 KB) and maximum total bytes; it does not
  interpret semantics.
- Cancellation aborts the HTTP stream and emits `Cancelled`.

### Prompt assembly

- Prompt defaults live in `src-tauri/prompts/review.md` and `refactor.md`,
  embedded with `include_str!`.
- User overrides live in `settings` as `prompt.review` / `prompt.refactor`.
- Request payload is a JSON object: `{mode, pageTitle, blocks:[{blockId, type,
  text}], roles:[...]}`.
- Cap: 15,000 words per request. Above that, AI actions are disabled with a
  "split this page" message. Chunking is deferred.
- The model must echo block IDs exactly and must not return text for existing
  blocks.

## 8. AI output contract

One JSON object per line (JSONL). Unknown `type` values are ignored. Unknown
fields are ignored. Invalid lines are counted and reported; they never block
valid lines.

### Review

```json
{"type":"comment","blockId":"019...","quote":"exact sentence","role":"needs_source","reason":"No attribution for the 40% figure."}
```

Validation:

- `blockId` exists in the submitted snapshot.
- `role` is one of `inaccurate`, `off_topic`, `needs_source`, `weak_claim`.
- `reason` is 1–160 characters, single line.
- `quote` is either empty (anchor to whole block) or an exact substring of the
  block's text. If not found, fall back to the whole block and mark the comment
  `unanchored` in the UI.
- At most 12 comments per 1,000 words, hard cap 60.

### Refactor

```json
{"type":"flag","blockId":"019...","role":"core_thesis","reason":"This is the claim."}
{"type":"outline","items":[
  {"kind":"block","blockId":"019..."},
  {"kind":"label","text":"Why this matters","level":2},
  {"kind":"block","blockId":"019..."}
]}
{"type":"cuts","blockIds":["019...","019..."]}
```

Validation and invariants:

- `outline.items` is a flat ordered list of `block` and `label` items.
- `label.text` is 1–6 words and ≤ 60 characters. No newline. `level` is 2 or 3.
- Flag roles are one of `core_thesis`, `go_deeper`, `tangent`, `unverified`.
- **Coverage invariant:** flatten all `outline` block items plus `cuts`; the
  multiset must equal the IDs in the submitted snapshot, each exactly once.
  Missing, duplicate, or unknown IDs invalidate the plan.
- No field may carry replacement text for a block. Extra fields are ignored.
- The plan is rejected if it contains zero blocks or more than 30 labels.

The plan is kept in memory only. If the app closes before Apply, it is lost; the
document is unchanged.

## 9. Refactor apply

1. Re-validate the plan against the current document and `rev`.
2. Rust creates a `page_versions` row with `source = 'ai_apply'`.
3. Frontend builds one ProseMirror transaction:
   - order blocks per `outline`,
   - insert label headings with `source=ai`, `provisional=true`,
   - remove cut blocks,
   - keep every other block's text untouched.
4. Run the verbatim check: for every non-label block, `textBefore ===
   textAfter`. Abort on any mismatch.
5. Commit the transaction (one undo step) and autosave.
6. Send cut blocks to Rust as `cut_blocks` rows, preserving `block_json`,
   original position, and source version.
7. Store flags as `annotations` with `kind='flag'`, replacing any previous open
   refactor flags for that page.
8. If the save fails, undo the transaction, keep the snapshot, and surface the
   error.

Undo reverts the editor; the next autosave persists the reverted state. The
snapshot remains available in history.

## 10. Comments and anchoring

- Comments are rendered as ProseMirror decorations, never document content.
- An anchor is `{blockId, quote, prefix, suffix}`:
  - find the block by ID;
  - if `quote` is non-empty, search its text, disambiguated by prefix/suffix;
  - if not found, mark `orphaned` but keep the comment visible in an orphan
    section.
- During a session, comment positions map through transactions
  (`tr.mapping.map`) so they follow edits immediately.
- Comments survive restart because they are stored in SQLite and re-anchored on
  load.
- Re-running Review replaces `open` comments for that page after confirmation.
  `resolved` and `dismissed` rows are retained.
- Editing a block does not delete its comments; it marks them for re-anchoring
  on the next load.

## 11. Versioning

Snapshots (`page_versions`) store full `doc_json`. Sources:

- `ai_apply` before every Refactor apply.
- `manual` from "Save version".
- `restore` before a restore.
- `autosave` when the page is dirty and the last autosave snapshot is ≥ 1 hour
  old.
- `import` for the initial imported document.

Retention:

- Keep all `manual`, `ai_apply`, and `restore` versions for 90 days.
- Keep hourly `autosave` versions for 7 days.
- Keep one `autosave` per day for 90 days.
- Hard cap 200 versions per page and 50 MB of version storage per page; prune
  `autosave` first, oldest first.
- Pruning runs on app launch and after each snapshot.

Restore:

1. Create a `restore` snapshot of the current document.
2. Load the selected version into the editor.
3. Autosave it as the new current state.
4. The restored version itself is never mutated.

History UI: timestamp, source badge, size, read-only preview, Restore. v1 shows
a block-level added/removed summary, not a rich inline diff.

## 12. Markdown import, export, backups

### Serialization

- The frontend serializes `doc_json → markdown` with `@tiptap/markdown` on every
  save and stores it in `markdown_cache`.
- A golden corpus in `tests/fixtures/markdown/` covers headings, paragraphs,
  nested lists, task lists, tables, quotes, code fences, links, emphasis,
  strikethrough, hard breaks, emoji, and duplicate paragraphs.
- If `@tiptap/markdown` fails a construct, the fallback is a custom serializer
  built on `prosemirror-markdown`. The corpus decides, not opinion.

### Export

- Export all pages, or the current page, to a chosen folder.
- Directory structure mirrors the page tree. Filenames are sanitized titles with
  collision suffixes.
- Each file starts with YAML frontmatter:

```yaml
---
id: 019...
title: "AI and Jobs"
created: 2026-12-04T10:00:00Z
updated: 2026-12-04T10:42:00Z
---
```

- A `manifest.json` lists page IDs, parents, order, and export time.
- Export is one-way. Imported files are parsed and create/update pages; the
  files are not watched afterward.

### Import

- Import one or more `.md` files, or a folder, into the selected parent.
- Frontmatter `title` overrides the filename; `id` is preserved when it does not
  collide, otherwise a new page ID is generated.
- Unsupported Markdown constructs are preserved as raw HTML/raw-text blocks, not
  dropped.
- Import runs in one transaction per page; a failure reports the file and leaves
  other pages intact.

### Backups

- On launch, if the last backup is > 24 h old, run one.
- Use SQLite's online backup API to copy the database to
  `backups/sloth-note-YYYY-MM-DD.db`.
- Also write `backups/export-YYYY-MM-DD.zip` containing the Markdown export and
  manifest.
- Retain 7 daily and 4 weekly backups, then prune.
- "Backup now" in Settings.
- If the database fails an integrity check on launch, do not write; offer the
  most recent backup.

## 13. Security and privacy

- API key: Keychain, service `app.slothnote.desktop`, account `deepseek`.
- The key is read in Rust per request; it is never returned to the frontend.
  Settings only receives `hasKey: boolean` and a masked hint.
- Logs redact keys, headers, and page text. Error messages are sanitized before
  crossing IPC.
- No telemetry, analytics, crash reporting, or update pings in v1.
- Network destinations: the configured provider base URL only.
- The SQLite file is stored unencrypted (same trust model as local Markdown
  files). FileVault is the at-rest protection. Encryption is a future option.

## 14. Failure handling

| Failure | Behavior |
| --- | --- |
| Save rev mismatch | Reject write, keep editor dirty, show banner |
| Disk full / read-only | Keep editor state, show persistent error, offer export |
| DB corrupt on launch | Read-only recovery mode, offer latest backup |
| AI network error | Keep partial comments, show retry; refactor plans unchanged |
| Invalid AI line | Drop line, count it, show "N suggestions skipped" |
| Plan invariant failure | Reject plan, keep document unchanged, show reason |
| App crash | Latest autosave snapshot and current write survive WAL |
| Missing Keychain item | Disable AI actions with a link to Settings |

## 15. Performance

- Editor state is local; autosave is debounced and transactional.
- Block IDs are attrs, so no per-keystroke document scan.
- Gutter flags and comments are decorations computed from annotation state, not
  from the document.
- Sidebar tree renders lazily; search is FTS5.
- Version snapshots are written only at the defined trigger points.
- Budgets: see `AGENTS.md` §8. Phase 0 records baselines; Phase 7 verifies.

## 16. Module boundaries

Frontend:

- `editor/` — schema, ID extension, slash menu, serialization, focus mode.
- `ai/` — plan types, JSONL parser, validators, apply transaction, panels.
- `pages/` — tree, CRUD, quick switcher.
- `settings/` — provider, keychain UI, prompt editor, data actions.
- `app/` — window shell, theme, shortcuts, first run.

Rust:

- `db/` — connection, migrations, repositories; no business rules elsewhere.
- `library/` — tree invariants, versions, annotations, cuts.
- `ai/` — provider trait, DeepSeek, SSE framing, cancellation.
- `export/` — markdown files, manifests, backups.
- `security/` — Keychain only.
- `commands/` — thin adapters; no SQL or HTTP directly.

Shared types: generate TypeScript types from serde structs where practical, or
keep a single `src/lib/ipc.ts` contract file mirrored by Rust tests.

## 17. Phase mapping

| Phase | Design sections |
| --- | --- |
| 0 Foundation | §1, §2, §15 baselines |
| 1 Library | §3, §5, §6, §12 import/export basics |
| 2 Editor | §4, §6, §12 serialization |
| 3 Provider | §7, §13 |
| 4 Versioning | §11 |
| 5 Review | §8 Review, §10 |
| 6 Refactor | §8 Refactor, §9 |
| 7 Hardening | §12 backups, §14, §15, packaging |

## 18. Deferred decisions

- Attachments/images and how they serialize to Markdown.
- AI table conversion and intra-page block nesting.
- Sync protocol, accounts, and conflict resolution.
- Collaboration/CRDT.
- Plugin API.
- Encryption at rest.
- Windows/Linux webview behavior.
