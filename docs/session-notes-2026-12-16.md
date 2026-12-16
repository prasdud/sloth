# Session Notes — 2026-12-16

Session focused on fixing the voice-first block granularity problem (a long
dictation lands as one paragraph block, so Review was coarse and Refactor could
not split or move sentences).

**Branch:** `main`
**Latest commit:** `c188350`
**Working app library (dev):** `/tmp/sloth-demo-lib`, remembered in
`~/Library/Application Support/app.slothnote.desktop/config.json`.

---

## Earlier in this session

### Follow-up PRs merged (#4–#20)

- #4 label UUIDv7 block IDs; #5 dialog focus trap/Escape; #6 IME guards.
- #7 provider id setting; #8 single active AI stream; #9 split `pages.rs`.
- #10 Cancel buttons; #11 privacy notice; #12 precondition disabling.
- #13 truncated Refactor plan UX; #14 streaming Review cards; #15 Retry/empty
  response UX; #16 panel workflow tests; #17 narrow-window Review layout;
  #18 accessibility cleanup; #19 base URL + prompt validation; #20 snapshot
  source/cut linking, duplicate-page block re-ID, newer-schema refusal, undo
  depth 200.

### Performance baseline

- `9fc6aed` — added `docs/baseline-performance-report-2026-12-15.md`,
  `scripts/app-perf.test.ts`, and `src-tauri/tests/perf.rs`.
- Release baseline (Apple M5, macOS 26.5): cold start 146 ms median warm,
  idle RSS 86–112 MiB, autosave 1.75 ms, DMG 6.46 MiB, idle CPU 0.31%.
- Real-app typing/paint timing and live AI latency remain unmeasured.

### Local run notes

- `pnpm install && pnpm tauri dev` runs the app.
- `SLOTH_LIBRARY_DIR=/tmp/sloth-test-lib pnpm tauri dev` only affects a fresh
  config; after first launch the active library in `config.json` wins.
- Delete `config.json` to force first-run onboarding.

---

## This session's main change: `ai-sentence-segments`

OpenSpec change: `openspec/changes/ai-sentence-segments/`.

### Root cause and decision

- The editor block was doing two jobs: editing/Markdown unit and AI unit.
  Voice rambles arrive as one large paragraph with one `blockId`.
- Review could only highlight the whole block (quote-span anchoring was
  unimplemented), and Refactor could only move/cut whole blocks.
- Fix: keep paragraph blocks as the editor/Markdown unit, derive ephemeral
  sentence-level **segments** for AI, implement exact quote-span anchoring in
  Review, and make Refactor operate on segments with verbatim apply.

### Commits

| Commit | Phase | Summary |
| --- | --- | --- |
| `f3f5d4e` | Spec | Added `openspec/changes/ai-sentence-segments/` proposal, design, tasks, delta specs. |
| `8582d88` | 1 — Segments | `src/ai/segments.ts`: deterministic sentence slicing with inline marks, bounded fallback for unpunctuated runs; Refactor preconditions require ≥2 segments. |
| `e314e5a` | 2 — Review anchoring | `src/lib/anchors.ts`, exact range decorations in `commentHighlights.ts`, prefix/suffix persistence, unanchored state, click-to-scroll, re-anchor Rust command `annotations_reanchor`. |
| `1610282` | 3 — Refactor on segments | Unit JSONL contract and prompt, verbatim apply preserving marks/links/hard breaks, split IDs, cut-pile sentence blocks, flag mapping, comment re-anchoring, grouped expandable preview. |
| `c188350` | 4 — Performance | Extended perf harness at 2k/5k/15k/25k words; recorded results in `docs/perf.md`. |

### Behavior changes

- **Review:** comments persist `blockId + quote + prefix + suffix`; highlights
  cover only the quoted span; clicking a card scrolls to it; stale quotes show
  `Unanchored` without a whole-block highlight; after Refactor split/reorder,
  open comments re-anchor by quote to their new blocks.
- **Refactor:** plans reference `unitId`s (`blockId:index`). Outline items are
  `paragraph` groups of units, atomic `block` items, and `label`s; `cuts` lists
  unit IDs; flags map from `unitId` to resulting blocks. One long paragraph with
  multiple sentences now enables Refactor.
- **Apply:** slices exact inline content into new paragraph blocks, keeps
  original IDs for intact blocks/first split piece and assigns fresh UUIDv7 IDs
  to later pieces, stores cut sentences as restorable cut-pile blocks, verifies
  text + inline formatting before saving, and writes cuts/flags/re-anchors only
  after a successful save.
- **Editor/Markdown/SQLite schema unchanged.** Segments are derived only at AI
  run/preview/apply time and never stored.

### Verification

| Check | Result |
| --- | --- |
| `pnpm typecheck` | pass |
| `pnpm lint` | pass |
| `pnpm format:check` | pass |
| `pnpm test` | 160 passed / 26 files |
| `cargo fmt --all -- --check` | pass |
| `cargo clippy --all-targets -- -D warnings` | pass |
| `cargo test` | 120 passed, 1 ignored perf test |
| Perf (15k words, jsdom median) | derive + validate **1.83 ms** (≤10 ms target), apply **2.64 ms** (≤50 ms budget) |
| Perf (25k words, jsdom median) | derive + validate **3.40 ms**, apply **4.46 ms** |

---

## Open items / not verified

- **Manual dictation smoke** in the running app: one long single-paragraph
  ramble → Review sentence highlights → Refactor sentence cut/move/group →
  Apply → Undo → Restore cut. Still unchecked in
  `openspec/changes/ai-sentence-segments/tasks.md`; needs a human with
  dictation.
- Live DeepSeek key smoke tests for Review/Refactor; AI latency/cost unmeasured.
- Human-only release work remains: Apple Developer signing/notarization,
  clean-Mac DMG test, Homebrew tap `prasdud/homebrew-sloth`, archive specs,
  tag `v1.0.0`.
- Existing known gaps from prior audit still open where not addressed here:
  sidebar resize + `⌘[`/`⌘]`, corrupt-DB recovery screen, Settings Data
  actions/folder picker, paste/import fidelity, focus-mode chrome, VoiceOver
  pass.
- `docs/handoff/README.md` "Current numbers" predates this session; the numbers
  in this file are current.
