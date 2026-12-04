# v1-foundation — Sloth Note

## Why

Writers who think by rambling are forced to choose between two bad tools:
linear editors that make you organize while you generate, and AI writers that
rewrite your draft into generic prose. Sloth Note splits the workflow: dump
freely, then explicitly ask for editorial structure while keeping every word.

v1 is the smallest shippable version of that loop: a fast local editor, two AI
editorial modes, version history, and trustworthy export.

## What Changes

Build the first macOS release of Sloth Note:

- A local SQLite library containing a tree of pages.
- A Tiptap block editor with persistent block IDs, slash commands, and
  autosave.
- **Review:** non-mutating margin comments anchored to the user's text.
- **Refactor:** a previewed plan that reorders, groups, and cuts existing
  blocks, with short AI labels rendered provisionally until accepted.
- Version history with restore.
- Markdown import/export and automatic backups.
- BYOK settings for DeepSeek, with the key in the macOS Keychain.
- A signed, notarized universal DMG and a Homebrew cask.

## Locked Decisions

| Decision | Choice |
| --- | --- |
| Name | Sloth Note |
| Bundle ID (provisional) | `app.slothnote.desktop` |
| Platform | macOS 13+, universal |
| Shell / UI | Tauri v2 · SolidJS · TypeScript · Tailwind |
| Editor | Tiptap 3.35.x · ProseMirror JSON |
| Storage | SQLite source of truth · Markdown export/import |
| Library location | `~/Documents/Sloth Note/` default, user-selectable |
| Page model | `pages.parent_id` tree; drag any page into any page |
| Navigation | Sidebar tree, one page open, no top tabs |
| Block identity | Persistent UUIDv7 `blockId` on every block |
| Versioning | Snapshot table; restore creates a new version |
| Provider | DeepSeek via OpenAI-compatible API, behind a Rust trait |
| AI output | Validated JSONL; no prose fields |
| Review roles | `inaccurate`, `off_topic`, `needs_source`, `weak_claim` |
| Refactor roles | `core_thesis`, `go_deeper`, `tangent`, `unverified` |
| AI labels | ≤ 6 words, provisional until accepted, editable/removable |
| Distribution | Notarized DMG on GitHub Releases · cask `sloth-note` |
| Telemetry | None |

## Scope

### In scope

- Create/open a library, page CRUD, nested page tree with drag and drop.
- Tiptap editor: headings 1–3, paragraphs, lists, quote, code, table, divider,
  bold/italic/strikethrough/code/link, slash menu, markdown input rules.
- Autosave, undo/redo, focus mode, block drag handle.
- Markdown import and one-way export with frontmatter and a manifest.
- Full-text search and quick switcher.
- Daily automatic backups.
- Version snapshots: before AI apply, manual save, restore, hourly autosave.
- Review comments with anchoring, orphan handling, resolve/dismiss/re-run.
- Refactor: plan preview, outline, cut pile, provisional labels, apply, undo,
  restore cuts, export cuts.
- DeepSeek settings, Keychain storage, connection test, prompt editor.
- Light/dark theme, keyboard-first navigation.
- Signed/notarized build and Homebrew cask.

### Out of scope (v1)

- Accounts, sync, sharing, real-time collaboration.
- Backlinks, graph, databases/views, block references, transclusion.
- Plugins/extensions, templates.
- Image/file attachments, math, footnotes.
- Mobile, Windows, Linux.
- Built-in speech-to-text (use OS dictation).
- AI chat, AI prose generation, AI rewriting.
- AI table conversion and intra-page block nesting (deferred to v1.1).
- Top tabs, multi-window.
- In-app auto-update.
- Telemetry, crash reporting, analytics.

## Success Criteria

A user can, on a fresh install:

1. Create a library and write a 2,000-word brain dump.
2. Run Review and see comments anchored to the right text, with the page
   revision unchanged.
3. Restart the app and find comments still anchored correctly.
4. Run Refactor, preview an outline and cut pile, apply it, undo it, and restore
   a cut block.
5. Restore a previous version without losing the current one.
6. Export the library to Markdown, delete the library, re-import the export, and
   recover the same page tree and text.
7. Complete all of the above without a single AI-authored sentence appearing in
   the document.
8. Stay within the performance budgets in `AGENTS.md` §8.

## Impact

- New repository structure: `src/`, `src-tauri/`, `openspec/`.
- New SQLite schema and migration system.
- New AI provider layer and prompt files.
- New packaging, signing, and release pipeline.
- No existing users or data to migrate.

## Risks

| Risk | Mitigation |
| --- | --- |
| `@tiptap/markdown` is an early release | Golden-file corpus from Phase 0; fallback to a custom `prosemirror-markdown` serializer |
| AI returns malformed or prose-like output | Strict JSONL schema, allowlists, invariant checks, one retry only |
| Block IDs drift or duplicate | Central ID extension; tests across edits, paste, undo, restore |
| Refactor damages user text | Verbatim byte check, snapshot before apply, one-step undo |
| SQLite corruption | WAL, integrity check on launch, daily backups, restore flow |
| Scope creep toward Notion | Explicit out-of-scope list; one phase per PR |
| Keychain prompts in unsigned builds | Set up Developer ID and notarization in Phase 0/7 |
| Markdown export loses structure | Round-trip tests for every supported construct; export manifest |
