# Sloth Note — Baseline Performance Report

**Date:** 2026-12-15 (17:18–17:24 IST, UTC+05:30)
**Commit:** `b4a856bf82141f6019b166bd4a6d23a01b42e1d0` (`main`, clean before harness files)
**Build:** release (optimized), `aarch64-apple-darwin`
**Scope:** full lab baseline before human smoke testing and signing. Every number here is reproducible with the commands in §12.

---

## 1. Environment

| Item | Value |
| --- | --- |
| Machine | Apple M5, 10 CPU cores, 16 GB RAM, arm64 |
| OS | macOS 26.5 (build 25F71) |
| Rust / Cargo | 1.100.1 / 1.100.1 |
| Node / pnpm | v26.11.1 / 11.21.0 |
| Tauri CLI | 2.13.0 |
| Active library during launch runs | `/tmp/sloth-demo-lib` (tiny existing library; see §4 caveat) |
| App config dir | `~/Library/Application Support/app.slothnote.desktop` |
| Measurement shell | `SLOTH_LIBRARY_DIR` temp libraries for the harness; release binary for launch runs |

---

## 2. North-star scorecard

Budgets are from `AGENTS.md` §8.

| Metric | Budget | Baseline (2026-12-15) | Status |
| --- | --- | --- | --- |
| Cold start to webview ready | ≤ 2.0 s | Warm: **133–167 ms** (median 146 ms); first after rebuild: **622 ms** | ✅ PASS |
| Open a 5k-word page | ≤ 300 ms | **Not measured in release app.** jsdom lower bound: parse 4.42 ms + editor mount 1.50 ms | ⚠️ UNVERIFIED (needs real-app check) |
| Keystroke p95 at 25k words | ≤ 16 ms | **0.82 ms** jsdom lower bound (p50 0.14, max 5.67); real-app number not measured | ✅ PASS (lower bound only) |
| Autosave write (5k-word page) | ≤ 50 ms | **1.75 ms** median, 3.25 ms p95/max (Rust release bench) | ✅ PASS |
| Idle RSS | ≤ 250 MB | **86–112 MiB** across runs (median 98.5); 30 s after ready: **90.7 MiB**; observed peak **101.3 MiB** | ✅ PASS |
| DMG size | ≤ 30 MB | **6.46 MiB** (6,774,508 bytes) | ✅ PASS |

No existing budget for the remaining sections; record them as the numbers to improve on.

---

## 3. Build cost and artifacts

| Metric | Value |
| --- | --- |
| `pnpm build` (Vite production) | **1.81 s** wall |
| `dist/` total | 4,728,505 bytes (4.51 MiB), 4 files (includes source map) |
| `dist/assets/index-*.js` | 795,703 bytes raw / 245,497 gzip / 207,403 brotli |
| `dist/assets/index-*.css` | 29,086 bytes raw / 6,302 gzip / 5,419 brotli |
| `dist/index.html` | 440 bytes raw / 292 gzip / 168 brotli |
| `dist/assets/index-*.js.map` | 3,903,276 bytes raw / 975,963 gzip / 802,169 brotli (not shipped in the app) |
| `cargo build --release` (after source changes; deps cached) | **26.07 s** |
| `cargo build --release` (no-op) | **0.39 s** |
| `pnpm tauri build --bundles dmg` (incremental; compile + bundle) | **34.90 s** |
| Release app binary | 18,059,568 bytes (17.22 MiB) |
| `Sloth Note.app` bundle | 18,119,241 bytes (17.28 MiB); 17,704 KiB on disk |
| DMG (`Sloth Note_0.1.0_aarch64.dmg`) | **6,774,508 bytes (6.46 MiB)**, UDZO/zlib compressed |
| DMG / app compression ratio | 37.4% |
| `__TEXT` / `__DATA` (binary) | 11,517,952 / 49,152 bytes |
| JS bundle chunking | single 795.7 kB chunk (Vite warns >500 kB); no code splitting |
| Frontend dependency tree | 204 MB `node_modules`, 305 top-level entries, 335 pnpm-lock resolution entries |
| Rust dependency tree | 836 `cargo tree` lines / 376 unique packages |

**Notes**
- `pnpm tauri build --bundles dmg` failed once because a stray mounted disk image from an earlier run (`/dev/disk5`) could not be unmounted by `bundle_dmg.sh`; after detaching it, the retry succeeded. Not a product bug, but worth knowing for CI/headless builds.
- Tauri deletes `Sloth Note.app` after producing the DMG; app bundle numbers above were measured by read-only mounting the DMG.

---

## 4. Startup, memory, and idle CPU

### Launch-to-ready (`pnpm perf:baseline`, release binary)

| Run | Ready (ms) | RSS at ready+4s (MB) |
| --- | --- | --- |
| 1 (first after rebuild) | 622 | 93 |
| 2 | 133 | 86 |
| 3 | 167 | 112 |
| 4 | 143 | 96 |
| 5 | 148 | 101 |
| 6 | 146 | 101 |

- **Warm median:** 146 ms; **min/max:** 133 / 167 ms; mean 147.4 ms.
- **First run after build:** 622 ms (cold-ish page cache / freshly linked binary).
- **RSS at +4 s:** median 98.5 MiB; range 86–112 MiB.

### Extended idle sample (32 s after ready)

- Ready: 221 ms.
- RSS at 4 s: 99.2 MiB; at 10 s: 91.2 MiB; at 30 s: 90.7 MiB; **peak observed: 101.25 MiB**.
- Average CPU over 58 samples (32 s): **0.31%**.
- Direct child processes reported by `pgrep -P`: none (WebKit helper processes are not children of the app binary on macOS, so the memory figure is the app process only).

### Caveats

- These launches used the existing active library in `~/Library/Application Support/app.slothnote.desktop/config.json` (`/tmp/sloth-demo-lib`, a nearly empty library), so this is a **returning-user launch**, not first-run onboarding. Overriding `HOME` did not redirect the Tauri config dir on macOS, so a true first-run cold start remains unmeasured.
- RSS is sampled from the main app process only; a full footprint including WebKit content/network processes is not captured.
- "Cold start" here is warm-cache launch after the build; dropping OS file caches (`purge`) was not performed.

---

## 5. Editor and interaction latency

### Tiptap in jsdom (existing harness — lower bound, no layout/paint)

`pnpm perf:editor` at 25,075 words, 120 trials:

| p50 | p95 | max |
| --- | --- | --- |
| 0.14 ms | **0.82 ms** | 5.67 ms |

This is a lower bound on ProseMirror transaction cost. The ≤ 16 ms budget must still be confirmed with real keyboard input in the release app.

### App logic in jsdom (new harness: `scripts/app-perf.test.ts`)

Median of 5 trials (max in parentheses); 2k / 5k / 25k word synthetic documents made of 100-word paragraphs with a heading every 10 paragraphs.

| Operation | 2k words (22 blocks) | 5k words (55 blocks) | 25k words (275 blocks) |
| --- | --- | --- | --- |
| Markdown → doc JSON (`markdownToDocJson`) | 3.39 ms (23.69) | 4.42 ms (6.06) | 31.91 ms (33.97) |
| JSON parse + Tiptap Editor mount/destroy (open-page lower bound) | 2.21 ms (3.24) | 1.50 ms (1.54) | 2.39 ms (2.55) |
| Doc → Markdown (`serializeMarkdown`, save path) | 0.08 ms (0.71) | 0.13 ms (0.18) | 0.37 ms (0.54) |
| Parse 60 JSONL lines + `validateReview` | 0.01 ms (0.12) | 0.03 ms (0.05) | 0.03 ms (0.08) |
| `validatePlan` (all blocks kept) | 0.01 ms (0.13) | 0.02 ms (0.03) | 0.06 ms (0.10) |
| `applyPlan` (all blocks kept) | 0.05 ms (0.13) | 0.13 ms (0.15) | 0.52 ms (0.55) |
| AI payload size (Refactor) | 15,663 bytes | 38,994 bytes | 194,549 bytes |
| Applied document size | 16,502 bytes | 41,216 bytes | 205,991 bytes |

The 2k parse max (23.69 ms) and 5k editor mount are first-call JIT effects; the 5k mount row is not directly comparable across sizes because of that.

---

## 6. Data-path and storage benchmarks (Rust release)

New harness: `src-tauri/tests/perf.rs` (ignored by default). Run with `cargo test --release --test perf -- --ignored --nocapture`. Numbers are medians unless noted; the whole test runs in 0.20 s.

| Operation | Baseline |
| --- | --- |
| Empty library DB size | 4.0 KiB |
| `page_save` — 5k-word page, 20 writes | **1.747 ms** median; 3.250 ms max/p95 |
| `page_get` — 5k-word page, 50 reads | 0.013 ms median |
| Create version snapshot — 5k-word page | 0.249 ms median |
| Restore version — 5k-word page | 1.272 ms |
| Duplicate 5k-word page (including block re-ID) | 1.204 ms |
| Seed 100 imported pages | 16.06 ms total |
| List live pages — 100 / 1,000 pages | 0.117 ms / 0.466 ms |
| Children of root — 100 / 1,000 pages | 0.072 ms / 0.355 ms |
| FTS search — 100 / 1,000 pages | 0.100 ms / 0.063 ms |
| `PRAGMA quick_check` — 100-page DB | 1.052 ms |
| Export 102-page library (Markdown + manifest) | 5.29 ms, 177,096 bytes |
| Daily backup of 100-page library (SQLite copy + zip) | 13.18 ms, 2 files, 1,632,635 bytes |
| Import 100 pages | 11.29 ms total |
| DB size — 100 pages with import/version snapshots + 5k page versions | 1,428.0 KiB |
| DB size — 1,000 empty created pages | 548.0 KiB |

**Note:** the 100-page library includes a 5k-word page with manual versions and one `import` version per imported page, while the 1,000-page library contains empty `create`d pages (no version rows), so those two DB sizes are not directly comparable.

---

## 7. Frontend bundle composition

- Single JS bundle is 795.7 kB minified (245.5 kB gzip / 207.4 kB brotli); Vite emits the >500 kB chunk warning. Tiptap/ProseMirror, Solid, and all UI live in one chunk.
- CSS is 29.1 kB minified (6.3 kB gzip).
- Source maps add 3.9 MB to `dist/` but are not part of the app bundle.
- No dynamic imports / code splitting today.

---

## 8. AI pipeline (provider-independent)

Covered in §5 for payload construction, JSONL parsing/validation, plan validation, and apply. Local costs are sub-millisecond to low single-digit milliseconds even at 25k words; provider latency dominates.

**Not measured (needs a live DeepSeek key + human):** time to first token, total Review/Refactor wall time on a 2k-word dump, real-model invalid-line rate, token/cost per run, real-app streaming render time.

---

## 9. Test and quality costs (same commit)

| Check | Result | Wall time |
| --- | --- | --- |
| Vitest (`pnpm test`) | 132 passed / 23 files | 3.55 s |
| Typecheck (`pnpm typecheck`) | clean | 1.44 s |
| Lint (`pnpm lint`) | clean | 0.85 s |
| Rust tests (`cargo test --release`) | 119 passed (perf ignored) across 10 binaries | 9.95 s total incl. 4.62 s compile |
| `cargo fmt --check` / `cargo clippy -D warnings` | clean | — |

Note: `scripts/app-perf.test.ts` is excluded from the default Vitest run by `vitest.perf.config.ts` (the perf config only includes `scripts/**/*.test.ts` and is invoked explicitly).

---

## 10. Not measured / known gaps in this baseline

1. **Real-app interaction:** keystroke p95 in the release app with a real keyboard; open-5k-page time end-to-end; scrolling/typing paint and layout cost. The jsdom numbers are lower bounds only.
2. **First-run onboarding** startup (fresh config, no library) and first-run data-dir setup.
3. **Total memory footprint** including WebKit helper processes, and peak RSS while editing a 25k-word page.
4. **Energy / CPU under interaction** (Instruments or `powermetrics`), and GPU/compositor cost.
5. **Full clean release build** from an empty Cargo target (only incremental/no-op times measured) and full Tauri universal build; local build is Apple Silicon only.
6. **Live AI provider latency, token usage, and cost.**
7. **Window resize/UI frame timing**, slash menu, drag-and-drop, and long-page save under concurrent typing.
8. **CI wall time** on GitHub Actions (not queried in this run).

---

## 11. Interpretation

- All six existing budgets that could be measured passed with wide margin: cold start ~14× under budget, autosave ~29× under, idle RSS ~2.5× under, DMG ~4.6× under.
- The only budget not yet verified in the real app is **open a 5k-word page**; the jsdom lower bound is tiny (≈6 ms), so risk is in WebKit layout/first paint, not the app logic.
- Data paths are not a bottleneck at 100–1,000 pages: every operation measured is ≤ ~13 ms in release mode (exports and backups included).
- Biggest future optimization levers if needed: single 795 kB JS chunk (code splitting), real-app typing/paint profiling, and memory footprint including WebKit helpers. None are currently near budget.

---

## 12. How to reproduce

```bash
# 1. Build and bundle
pnpm build
pnpm tauri build --bundles dmg

# 2. Startup + idle RSS (release binary must exist)
(cd src-tauri && cargo build --release)
for i in 1 2 3 4 5 6; do bash scripts/perf-baseline.sh; done

# 3. Editor keystroke lower bound
pnpm perf:editor

# 4. App-logic micro-benchmarks (writes /tmp/sloth-app-perf.json)
pnpm exec vitest run --config vitest.perf.config.ts scripts/app-perf.test.ts

# 5. Rust data-path benchmarks (ignored by default)
cd src-tauri && cargo test --release --test perf -- --ignored --nocapture

# 6. Quality checks
pnpm typecheck && pnpm lint && pnpm test
cd src-tauri && cargo fmt --all -- --check && cargo clippy --all-targets -- -D warnings && cargo test
```

### Harness files added for this baseline

- `scripts/app-perf.test.ts` — jsdom benchmarks for Markdown parse/serialize, editor mount, and AI pipeline logic at 2k/5k/25k words.
- `src-tauri/tests/perf.rs` — ignored release-mode benchmark for saves, reads, versions, duplicates, list/children/search, export, backup, import, and storage size.
- Existing: `scripts/perf-baseline.sh`, `scripts/editor-perf.test.ts`, `docs/perf.md` (earlier phase-by-phase logs).
