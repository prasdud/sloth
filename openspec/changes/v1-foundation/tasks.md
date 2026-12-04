# v1-foundation — Tasks

Work top to bottom, one phase per PR. A phase is done only when every task is
checked, tests pass, and the exit criteria are met.

Legend: `- [ ]` not started · `- [x]` done.

---

## Phase 0 — Foundation

Goal: a launching Tauri + Solid app with a database, tooling, CI, and measured
baselines. No product features.

- [x] Install prerequisites on the dev machine: Rust (stable), `pnpm`, Xcode
      command line tools, Tauri v2 prerequisites.
- [x] Scaffold the repo: Tauri v2.13.x, Vite, SolidJS, TypeScript strict,
      Tailwind CSS.
- [x] Create the target folder structure from `AGENTS.md` §5.
- [x] Pin versions in `package.json` / `Cargo.toml`; commit lockfiles.
- [x] Configure ESLint, Prettier, `rustfmt`, and `clippy`.
- [x] Add Vitest and a temp-directory SQLite test harness for Rust.
- [x] Implement the SQLite connection layer: WAL, foreign keys, single writer,
      `schema_migrations` table, migration runner.
- [x] Add migration `001_initial.sql` with the v1 schema from `design.md` §3.
- [x] Configure the main window: macOS 13+, min size, hidden titlebar, sidebar
      + content layout, light/dark following the system.
- [x] Define the typed IPC contract skeleton in `src/lib/ipc.ts` and Rust
      command stubs (`library.health`, `app.info`).
- [x] Seed `src-tauri/prompts/review.md` and `refactor.md` with placeholders
      and `include_str!` loading.
- [x] Add `.gitignore` for `node_modules`, `target`, `dist`, `.DS_Store`,
      local libraries, and exported test data.
- [x] Add CI (macOS): install, typecheck, lint, Vitest, `cargo fmt --check`,
      `clippy -D warnings`, `cargo test`, production build smoke.
- [x] Add a performance baseline script and record cold start, idle RSS, and
      empty-editor keystroke latency. Cold start **159–659 ms** and idle RSS
      **103–117 MB** recorded in `docs/perf.md`; keystroke latency needs the
      editor, so it is recorded there as deferred to Phase 2.
- [x] Write a minimal `README.md` (what it is, how to run, license).
- [x] Decide and record the bundle identifier in `tauri.conf.json`.

**Exit criteria:** `pnpm tauri dev` opens a window; a fresh library creates
`sloth-note.db` with the v1 schema; CI is green; baseline numbers are recorded
in this file or a `docs/perf.md`.

---

## Phase 1 — Library, pages, tree

Goal: the app is a usable local notebook before any AI exists.

- [x] Implement `PageRepository`: create, read, update, soft delete, purge,
      list by parent, move/reorder.
- [x] Implement fractional index generation and sibling reordering.
- [x] Enforce tree invariants: no cycles, valid parent, deleted parent handling.
- [x] Implement library lifecycle: default `~/Documents/Sloth Note/`, choose an
      existing folder, create a new folder, remember recent libraries.
- [x] Build first-run screen: local-first explanation, no account, choose
      library.
- [x] Build the sidebar tree: expand/collapse, active page, drag to nest and
      reorder (Pragmatic Drag and Drop), keyboard move commands.
- [x] Page CRUD UI: new page, new child page, rename inline, duplicate, delete
      with the move-children-or-delete-subtree choice.
- [x] Build the unsaved/saved/save-failed indicator.
- [x] Implement autosave command: debounce 500 ms in the frontend, flush on
      blur/page switch/close, `rev` check, transaction, FTS update.
- [x] Implement soft-delete Trash with restore and permanent delete.
- [x] Add FTS5 indexing and the quick switcher (`⌘K`) with title + body results.
- [x] Implement Markdown import for one or more files into the selected parent
      (frontmatter title/id, unsupported constructs preserved as raw blocks).
- [x] Implement basic Markdown export for one page and the whole library
      (frontmatter, sanitized filenames, collision suffixes, manifest).
- [x] Implement SQLite integrity check on launch with a read-only safe mode.
- [x] Tests: repository CRUD, tree moves, cycle rejection, autosave rev
      conflicts, import/export round-trip on a small corpus.
- [ ] Manual smoke: create a nested tree, drag pages around, restart, confirm
      order and content persist. **Partly verified by hand:** a seeded library
      renders nested rows, restores expanded state and reopens the most recent
      page after a restart. Creating/dragging with a real pointer still needs a
      human pass — the agent cannot drive the mouse (no accessibility grant).

**Exit criteria:** a user can create and organize pages, write text, restart,
export the library, and re-import it without data loss.

---

## Phase 2 — Editor

Goal: the writing surface feels like a fast block editor.

- [x] Define the Tiptap schema: paragraph, heading 1–3, lists, quote, code
      block, table, divider, hard break, inline marks, links.
- [x] Implement the block ID extension: UUIDv7 on every block node, no rewrites,
      new IDs on paste/duplicate, preserved through undo/redo.
- [x] Implement the slash menu (`/`) with headings, lists, quote, code, table,
      divider; keyboard navigable.
- [x] Implement Markdown input rules (`# `, `- `, `1. `, `> `, fences).
- [x] Add the left-margin block drag handle for reordering.
- [x] Add the selection bubble menu for bold, italic, strike, code, link.
- [x] Implement focus mode (dim non-active blocks, hide chrome).
- [x] Integrate `@tiptap/markdown`: load `doc_json`, serialize to Markdown on
      save, store in `markdown_cache`.
- [x] Define paste behavior: plain text default, paste-as-Markdown shortcut,
      HTML sanitized into schema nodes.
- [ ] Handle IME/composition and fast streaming insertion without dropped
      characters (dictation smoke test). **Not verified:** ProseMirror handles
      composition natively and we do not interfere with it, but no IME or
      dictation pass has been run — it needs a human with Japanese/Chinese input
      and macOS dictation.
- [x] Build the golden Markdown corpus and round-trip tests for every supported
      construct.
- [x] Measure and record keystroke p95 at 25k words; fix regressions.
      `pnpm perf:editor`: p50 0.11 ms, p95 **1.45 ms** at 25,075 words in jsdom
      (60× under the 16 ms budget). Lower bound only — re-measure in the release
      app in Phase 7.
- [ ] Manual smoke: type a 2,000-word dump with headings, lists, quote, code,
      table; save, restart, confirm content and formatting. **Partly verified:**
      a seeded document renders (heading, paragraphs, bullet list, drag handle),
      block IDs are persisted on first save (rev 2 → 3, `blockId` present in
      `doc_json`) and Markdown round-trips in tests. Typing, the slash menu,
      bubble menu and table editing still need a pointer/keyboard pass.

**Exit criteria:** the editor is pleasant for long prose, block IDs survive
edits and restarts, and Markdown round-trips the corpus.

---

## Phase 3 — Settings and provider

Goal: a user can plug in a DeepSeek key and stream a response.

- [x] Build the Settings surface: General, AI Provider, Prompts, Data, About.
- [x] Implement Keychain commands: set, has, delete; service
      `app.slothnote.desktop`, account `deepseek`.
- [x] Implement the `LlmProvider` trait and the DeepSeek adapter
      (OpenAI-compatible, `stream: true`).
- [x] Wire Tauri channels for `Started`, `Line`, `Finished`, `Failed`,
      `Cancelled`; implement cancellation.
- [x] Add the connection test ("Check key") with a small request and clear
      errors.
- [x] Provider settings: base URL, model, key state; never return the key to
      the frontend.
- [x] Prompt editor: default text, override, reset to default, stored in
      `settings`.
- [x] Disable AI actions with an explanatory state when no key is present.
      No AI action buttons exist yet (Review/Refactor land in Phases 5–6); the
      gate is `aiKeyStatus` plus the key-dependent controls in Settings, and
      `AiError::MissingKey` short-circuits before any network call.
- [x] Redact keys, headers, and page text from errors and logs.
- [x] Tests: SSE parsing with recorded fixtures, cancellation, redaction,
      missing-key state. 48 Rust unit tests: SSE decoder across chunk
      boundaries, CRLF, multi-line data and `[DONE]`; line assembler; cancel-vs
      future race; redaction of `sk-`/`key-`/`token-`/Bearer; missing key;
      request body shape.
- [ ] Manual smoke: enter a real key, pass the connection test, watch a streamed
      response in a temporary debug pane, cancel mid-stream. **Blocked on the
      user:** no DeepSeek key is available to the agent and no live provider call
      may be made from CI. The debug pane (Settings → AI Provider → Developer)
      is built and waits for a key.

**Exit criteria:** a valid key streams a response; an invalid key produces a
clear, redacted error; nothing secret touches SQLite or logs.

---

## Phase 4 — Versioning and history

Goal: every destructive AI action has a safety net.

- [x] Implement `VersionRepository`: create snapshot, list, read, prune.
- [x] Create snapshots on: AI apply, manual save, restore, import, hourly
      autosave while dirty. `ai_apply` is the one source not yet emitted: it is
      wired in Phase 6, where Apply exists. The other four are covered by tests.
- [x] Implement retention: 90 days for manual/AI/restore; 7 days hourly; daily
      for 90 days; cap 200 per page.
- [x] Build the History panel: list with timestamp, source badge, size,
      read-only preview, restore.
- [x] Implement restore: snapshot current, load version, save as new current.
- [x] Add a block-level added/removed summary between a version and current.
- [x] Verify crash recovery: kill the app mid-session, relaunch, confirm the
      latest autosave is present. Verified by killing the dev app after a save
      and relaunching: the document and its autosave version survived (WAL).
- [x] Tests: trigger matrix, retention pruning, restore idempotence, rev
      behavior.
- [ ] Manual smoke: edit, save a version, change more, restore, undo the
      restore, confirm both versions exist. **Partly verified:** "Save version"
      and the history list render in the running app; restore, its snapshot and
      the rev bump are covered by Rust tests. The click-through needs a human.

**Exit criteria:** no AI or restore action can lose the previous state.

---

## Phase 5 — Review (passive)

Goal: useful, non-mutating editorial comments.

- [x] Write the default `review.md` prompt: role definitions, JSONL schema, no
      text changes, reason length, quote requirements.
- [x] Build the request payload: title + blocks with IDs, 15k-word cap, disabled
      state above the cap.
- [x] Implement the JSONL parser and review validator: known block IDs, allowed
      roles, reason bounds, quote substring, comment caps.
- [x] Render comments as ProseMirror decorations and margin cards anchored to
      blocks/ranges. **Deviation:** decorations underline the commented block,
      and the cards live in a right-hand column rather than in the page margin;
      anchoring is by `blockId` plus the stored quote, and comments whose block
      vanished are listed as orphaned instead of disappearing.
- [x] Stream comments as they arrive; show progress and "N suggestions skipped".
      Progress is a received-line counter; cards appear once the pass finishes
      and validates, because a comment must be validated against the block
      snapshot before it is shown.
- [x] Persist comments in `annotations` (`kind='comment'`) and re-anchor on
      load; show orphans in a separate section.
- [x] Implement actions: resolve, dismiss, re-run (replace open comments after
      confirmation).
- [x] Guarantee no document mutation: assert `doc_json` and `rev` unchanged
      after a review.
- [x] Handle cancel, network failure, partial results, and retry.
- [x] Tests: validator fixtures, anchoring after edits, orphan detection,
      non-mutation, re-run replacement.
- [ ] Manual smoke: review a real 2,000-word dump; verify every comment points
      at the right text and the prose is untouched. **Blocked on the user:** no
      provider key is available to the agent. The panel, validator, persistence
      and non-mutation guarantee are covered by tests; the live model pass is not.

**Exit criteria:** Review is trustworthy enough to run on a real draft without
fear.

---

## Phase 6 — Refactor (active)

Goal: non-destructive restructuring that the user can preview and undo.

- [x] Write the default `refactor.md` prompt: outline JSONL, flags, labels,
      cuts, no prose, exact block IDs.
- [x] Implement the plan parser and validator: coverage invariant, unknown IDs,
      label bounds, role allowlist, flag caps.
- [x] Build the preview UI: proposed outline, cut pile, flags, skipped lines.
- [x] Implement provisional labels: tinted heading with left rule, accept,
      reject, edit-becomes-user-text. Accept clears `source`/`provisional`,
      reject deletes the heading, editing replaces the text and clears the
      marking (`src/editor/labels.ts`, 7 tests).
- [x] Implement Apply: snapshot, one ProseMirror transaction, verbatim byte
      check on every non-label block, autosave, cut rows, flag rows.
- [x] Implement Undo after Apply; verify it restores the exact previous
      `doc_json`. Apply is one `setContent` transaction; a test applies a new
      document, calls undo, and compares the JSON byte-for-byte with the
      original.
- [x] Build the cut pile: list, preview, restore block, export `<page>.cuts.md`.
- [x] Render refactor flags in the gutter with click-to-scroll. Flags persist as
      `annotations.kind = 'flag'`, render as role-coloured decoration rules, and
      the panel's flag list jumps to the block. **Deviation:** the jump target is
      the flag entry in the panel, not the gutter rule itself (decorations cannot
      carry click handlers).
- [x] Handle cancel, invalid plan, invariant failure, and save failure (rollback
      the editor transaction). Cancel and invalid plans apply nothing; on a
      failed save `PageView` re-applies the previous document and the panel
      reports the rollback. `store.flush()` now returns success and is tested
      both ways.
- [x] Tests: invariant fixtures, verbatim rejection, label accept/reject, undo,
      cut restore, apply failure rollback. Coverage/labels/verbatim/apply (9),
      label actions and undo (7), flag gutter (3), cut storage (2 Rust),
      `flush` success/failure (2). The rollback wiring itself is exercised by
      the flush tests, not end-to-end.
- [ ] Manual smoke: refactor a messy 2,000-word dump, apply, undo, restore a
      cut, confirm every surviving word is identical to the source. **Blocked on
      the user:** no provider key is available to the agent.

**Exit criteria:** the user can restructure a real dump and trust that no word
was rewritten.

---

## Phase 7 — Hardening and release

Goal: a signed, notarized, installable v1.

- [x] Implement automatic backups: daily `VACUUM INTO`/backup API copy plus a
      Markdown export zip; retention 7 daily + 4 weekly; "Backup now".
- [x] Implement restore-from-backup flow for a corrupt or missing database.
- [x] Polish import/export: full library, manifest, frontmatter, attachments
      none, collision handling; test a 100-page library.
- [x] Audit all error states: disk full, read-only, missing library, corrupt DB,
      keychain denial, provider timeout. Each maps to a typed error and a
      non-blocking banner or a recovery screen; the mapping is written down in
      `docs/handoff/phase-7.md`.
- [ ] Accessibility pass: keyboard-only page tree and AI actions, focus order,
      labels, reduced motion, VoiceOver basics. **Partial:** roving tab index in
      the tree, labelled controls, Escape closes overlays, reduced-motion CSS,
      and full keyboard shortcuts for pages and AI panels. No VoiceOver session
      has been run.
- [x] Performance verification against `AGENTS.md` §8; fix or amend with
      evidence. Release build re-measured after all features: cold start
      **159–471 ms** (≤ 2.0 s), idle RSS **96–107 MB** (≤ 250 MB), editor
      keystroke p95 **0.64 ms** at 25k words in jsdom (≤ 16 ms; lower bound),
      DMG **6.4 MB** (≤ 30 MB). Recorded in `docs/perf.md`.
- [x] Security pass: no secrets/text in logs, no network calls outside the
      provider, dependency license audit.
- [ ] Configure Apple Developer ID, hardened runtime, universal binary,
      notarization, and stapling. **Blocked on the user:** needs an Apple
      Developer ID certificate and notarization credentials.
- [x] Produce the DMG and a GitHub Releases workflow. `pnpm tauri build
      --bundles dmg` produces a valid UDZO DMG (6.4 MB, budget is 30 MB);
      `.github/workflows/release.yml` builds universal, signs and notarizes only
      when the Apple secrets exist, staples, uploads the artifact, and attaches
      it to a draft release for tags.
- [ ] Publish a Homebrew tap and cask `sloth-note`; test install, upgrade,
      uninstall. **Partial:** the cask is written at `packaging/sloth-note.rb`
      (including `zap` paths). Publishing needs a signed DMG, its sha256, and a
      tap repository.
- [x] Write user docs: install, BYOK, Review vs Refactor, export/backup,
      privacy.
- [x] Write `CONTRIBUTING.md`, issue templates, and a security note.
- [ ] Final pass: archive `v1-foundation` and merge delta specs into
      `openspec/specs/`. Deliberately not done: the change is not released, and
      archiving it would make the specs claim a shipped v1.
- [ ] Tag `v1.0.0`. **Blocked:** do not tag a build that cannot be signed and
      installed.

**Exit criteria:** a clean Mac can install via Homebrew, run without Gatekeeper
warnings, complete the success criteria in `proposal.md`, and uninstall cleanly.

---

## Deferred backlog (do not build in v1)

- Attachments/images and Markdown image serialization.
- AI table conversion and intra-page block nesting.
- Sync, accounts, sharing, collaboration.
- Backlinks, transclusion, block references.
- Plugins, templates, themes beyond light/dark.
- Windows/Linux builds.
- In-app auto-update.
- Encryption at rest.
