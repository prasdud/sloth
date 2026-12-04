# Handoff index

Read `AGENTS.md` first, then the phase handoffs in order. Each one records what
was verified (with commands), the decisions taken that are not in the specs, and
the traps for the next phase.

| Phase | State | Handoff |
| --- | --- | --- |
| 0 Foundation | **complete** | `phase-0.md` |
| 1 Library, pages, tree | **complete** except pointer-driven manual smoke | `phase-1.md` |
| 2 Editor | **complete** except IME/dictation and typing smoke | `phase-2.md` |
| 3 Settings and provider | **complete** except a live-key smoke | `phase-3.md` |
| 4 Versioning and history | **complete** except `ai_apply` (now wired in 6) and click smoke | `phase-4.md` |
| 5 Review | **complete** except a live-model smoke | `phase-5.md` |
| 6 Refactor | **partial** — plan path done; labels accept/reject, gutter flags, undo/rollback tests open | `phase-6.md` |
| 7 Hardening and release | **not started** — needs Apple signing credentials | — |

## Blocked on the user (cannot be done by an agent)

1. **Live AI smoke tests** (Phases 3, 5, 6): a DeepSeek API key in the Keychain.
   Enter it in Settings → AI Provider, press "Check key", then "Send test".
2. **Pointer-driven manual smoke** (Phases 1, 2): drag pages, slash menu, bubble
   menu, table editing, IME and dictation. The agent has no accessibility grant
   to drive the mouse or keyboard.
3. **Phase 7 signing/notarization**: Apple Developer ID certificate, app-specific
   password / API key, and permission to publish a GitHub Release and Homebrew
   tap.

## Current numbers

- Frontend: 71 Vitest tests across 13 files.
- Rust: 108 tests across 11 binaries.
- Editor keystroke p95 at 25k words: 1.45 ms in jsdom (lower bound).
- Release cold start 159–659 ms; idle RSS 103–117 MB.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`,
  `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test`: all clean.
