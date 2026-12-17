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
| 6 Refactor | **complete** except the live-model manual smoke | `phase-6.md` |
| 7 Hardening and release | **partial** — backups, transfers, error audit, security, accessibility, docs, perf done; signing/notarization/cask/tag blocked on credentials | `phase-7.md` |

## Blocked on the user (cannot be done by an agent)

1. **Live AI smoke tests** (Phases 3, 5, 6): a DeepSeek API key in the Keychain.
   Enter it in Settings → AI Provider, press "Check key", then "Send test".
2. **Pointer-driven manual smoke** (Phases 1, 2): drag pages, slash menu, bubble
   menu, table editing, IME and dictation. The agent has no accessibility grant
   to drive the mouse or keyboard.
3. **Phase 7 signing/notarization**: Apple Developer ID certificate, app-specific
   password / API key, and permission to publish a GitHub Release and Homebrew
   tap.
4. **A VoiceOver pass** over the page tree and AI panels, which needs a human
   listening.

## Current numbers

- Frontend: 252 Vitest tests across 42 files.
- Rust: 120 tests across 12 binaries (1 ignored perf test).
- Editor keystroke p95 at 25k words: 0.64 ms in jsdom (lower bound).
- Release cold start 159–471 ms; idle RSS 96–107 MB.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`,
  `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test`: all clean.
