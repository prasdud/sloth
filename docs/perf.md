# Performance baselines

Budgets live in `AGENTS.md` §8. Phase 0 records the floor; later phases that
touch a hot path re-measure and record a new row. Measure a release build on
Apple Silicon.

## How to measure

```bash
cd src-tauri && cargo build --release && cd ..
pnpm perf:baseline
```

The app prints `sloth:ready-ms=<n>` on stderr when the webview is ready
(`RunEvent::Ready`), which the script reads as cold start. Idle RSS is sampled
four seconds after ready, before the process is terminated.

## Baselines

| Date | Build | Cold start to ready | Idle RSS | Keystroke p95 (25k words) | Notes |
| --- | --- | --- | --- | --- | --- |
| 2026-12-04 | dev (`cargo build`) | 893 ms | not sampled | not applicable | `pnpm tauri dev`; includes vite + debug binary |
| 2026-12-04 | release | 659 ms first run, 159–194 ms warm (4 runs) | 103–117 MB | not applicable | Phase 0 shell only; budget ≤ 2.0 s / ≤ 250 MB |

Phase 7 re-measured the release build after all features landed:

| Date | Build | Cold start to ready | Idle RSS | Notes |
| --- | --- | --- | --- | --- |
| 2026-12-05 | release | 471 ms first run, 159–195 ms warm (3 runs) | 96–107 MB | full app: tree, editor, AI panels, backups; budgets ≤ 2.0 s / ≤ 250 MB |

Bundle size: `tauri build --bundles dmg` produces `Sloth Note_0.1.0_aarch64.dmg`
at **6.4 MB** (44 MB uncompressed), against the 30 MB budget. The CI release
workflow builds universal; the local check was Apple Silicon only.

Phase 2 adds the editor measurement:

| Date | Build | Keystroke p50 / p95 at 25k words | How |
| --- | --- | --- | --- |
| 2026-12-05 | jsdom (vitest) | 0.11 ms / 1.45 ms (max 3.24, 120 trials) | `pnpm perf:editor` |

**Caveat:** jsdom has no compositor, layout, or paint, so this is a lower bound
on the ProseMirror transaction cost, not a real typing measurement. The 16 ms
budget must be confirmed in the release app with a real keyboard; that check is
still owed in Phase 7.

Phase 0 shell sits well inside both budgets. The release cold start is
159–194 ms once the binary and library are in the OS page cache; 659 ms is the
first run after a build, which is the number to watch when features land.

### Deferred measurements

- **Keystroke p95 at 25k words** needs the Tiptap editor, which lands in Phase 2.
  Phase 0 has no editing surface, so there is nothing honest to measure yet.
  Phase 2 owns this baseline and the regression gate.
- **Open a 5k-word page** likewise depends on the page model (Phase 1) and the
  editor (Phase 2).
