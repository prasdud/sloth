# Handoff — Phase 2 (Editor)

The Tiptap editor is in: real schema, persistent block IDs, slash menu, bubble
menu, drag handle, focus mode, Markdown serialization, and a round-trip corpus.
Two Phase 2 tasks stay open because they need a human at the keyboard (IME and
the full manual smoke); everything else is checked in `tasks.md`.

## Verified on 2026-12-05 (macOS 26.5, arm64)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck / lint / format | `pnpm typecheck && pnpm lint && pnpm format:check` | clean |
| Frontend tests | `pnpm test` | 50 passed (9 files) |
| Editor tests | part of above | 18 passed |
| Frontend build | `pnpm build` | 91 kB js (gzip 29 kB) |
| Rust tests | `cargo test` | 52 passed |
| Editor perf | `pnpm perf:editor` | p95 **1.45 ms** at 25,075 words (jsdom) |
| App runs | `pnpm tauri dev` | document renders, drag handle visible, `Saved` |
| Block IDs persist | seeded library, relaunch | rev 2 → 3, `blockId` written into `doc_json` |

## What was built

- `src/editor/schema.ts` — `buildExtensions()`: StarterKit (headings capped at
  3, link configured, input rules included), TableKit, Placeholder, Markdown,
  BlockId, FocusMode. `markdownToDocJson()` for imports, `serializeMarkdown()`
  with a word-preserving fallback.
- `src/editor/blockId.ts` — global `blockId` attribute on every block type, a
  ProseMirror plugin that assigns ids to new/duplicated blocks, and
  `ensureBlockIds()` which normalises JSON at load time (used before the editor
  is constructed, so opening a page does not mark it dirty by accident).
- `src/editor/uuid.ts` — UUIDv7 generator (time-ordered) with tests.
- `src/editor/Editor.tsx` — editor instance, slash menu (typed `/query`,
  arrow keys, Enter), formatting bubble menu incl. a link input, drag handle,
  focus-mode toggle plumbing, and paste rules.
- `src/editor/focusMode.ts` — decoration-based dimming of non-active blocks.
- `src/pages/PageView.tsx` — Focus button, save indicator, conflict/recovery
  banners; the textarea is gone.
- `src/pages/store.ts` — `onDocChange(docJson, markdown)` replaces the Markdown
  textarea path; autosave writes both.

## Decisions taken this phase

1. **No `@tiptap/solid` binding exists.** The editor is instantiated directly
   with `new Editor({ element })` inside `onMount`; the DOM node is owned by
   Solid, events flow back through `onUpdate`. Do not add a framework wrapper.
2. **Block IDs are normalised as JSON before construction**, not by an
   `onCreate` transaction. A transaction would fire `onUpdate`, mark the page
   dirty on open, and autosave on every visit. The plugin handles everything
   after load (split, paste, duplicate, undo).
3. **`ensureBlockIds` re-ids later duplicates, keeps the first.** Comment/cut
   anchoring in later phases depends on ids being stable, so existing ids are
   never rewritten, even on load.
4. **`doc_json` is authoritative now.** `markdown_cache` is derived with
   `editor.getMarkdown()` on every change; if serialization ever throws,
   `getText()` is used so no words are lost (formatting would be, which is why
   the corpus test exists).
5. **`src/lib/markdown.ts` was deleted**, as promised in the Phase 1 handoff.
   Imports now go through `markdownToDocJson()` so imported pages get real block
   IDs and the same schema as typed pages.
6. **Paste policy:** plain text and HTML paste through the schema (unknown
   markup is dropped); ⇧⌘V pastes the clipboard as Markdown. `handlePaste` reads
   modifier keys via a cast because DOM's `ClipboardEvent` type omits them.
7. **Perf bench lives outside the normal test run** (`vitest.perf.config.ts`,
   `scripts/editor-perf.test.ts`, `pnpm perf:editor`). jsdom numbers are a lower
   bound with no layout/paint.

## Traps for Phase 3 (settings + provider)

- The editor's first update after load schedules a save **by design**: that is
  what persists newly assigned block IDs. Do not "fix" the brief `Unsaved`
  state on open by suppressing it; verify instead that `rev` bumps once.
- `store.loadPage` must set draft signals *before* `setPage`. Mounting the
  editor reads `docJson` synchronously; swapping the order renders an empty
  document (this bug happened and is easy to reintroduce).
- `PageView` renders the editor only while `store.page()` is set; anything that
  adds a second editing surface must flush first.
- `buildExtensions()` is the single schema source. Settings (Phase 3) must not
  create a second editor configuration.
- The Markdown extension is what makes `getMarkdown()` exist; removing it breaks
  saves silently at runtime, not at compile time.
- Table editing commands exist (`TableKit`), but no UI exposes add/remove
  row/column yet. That is deferred, not forgotten.

## Still open in Phase 2

- **IME/composition + dictation smoke** and the **2,000-word manual smoke**
  (typing, slash menu, bubble menu, table editing, restart). Both need a human.
  The seeded-document render and block-ID persistence were verified from the
  running app instead.
- Sidebar width is still fixed (carried over from Phase 1).
- `⌘[` / `⌘]` history navigation is still not built (app-shell spec).
