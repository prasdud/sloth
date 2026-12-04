# Handoff — Phase 7 (hardening and release)

Credential-free hardening is done: backups, the 100-page transfer test, the
error-state audit, the security pass, docs, and a fresh performance measurement.
Signing, notarization, the DMG, the Homebrew cask and the `v1.0.0` tag need
credentials and are still open.

## Verified on 2026-12-05 (macOS 26.5, arm64)

| Check | Command | Result |
| --- | --- | --- |
| Rust tests | `cargo test` | 111 passed (12 binaries) |
| Frontend tests | `pnpm test` | 83 passed |
| Typecheck / lint / format / build | `pnpm typecheck && pnpm lint && pnpm format:check && pnpm build` | clean |
| Rust fmt / clippy | `cargo fmt --all -- --check`, `cargo clippy --all-targets -- -D warnings` | clean |
| Release cold start | `pnpm perf:baseline` ×3 | 471 ms first, 159–195 ms warm |
| Idle RSS | `pnpm perf:baseline` ×3 | 96–107 MB |
| Editor keystroke p95 | `pnpm perf:editor` | 0.64 ms at 25,075 words (jsdom lower bound) |
| 100-page export → import | Rust test | 100 unique manifest paths, 100 pages restored |
| DMG builds | `pnpm tauri build --bundles dmg` | `Sloth Note_0.1.0_aarch64.dmg`, 6.4 MB, UDZO |
| Backup pair | Rust tests | one db + one zip per day, 7 daily + weekly retention, restore keeps a safety copy |

## What was built

- `backup.rs` — SQLite online backup + zipped Markdown export, daily `ensure`,
  retention (7 daily, newest of each of the last 4 ISO weeks, per kind),
  `latest`, `restore` with a pre-restore safety copy and WAL sidecar cleanup.
- `commands/backup.rs` — now/ensure/list/latest/restore; restore closes the
  library, swaps the file, reopens it, and the UI reloads.
- Settings → Data: Backup now, backup list with sizes, Restore with confirmation.
- Workspace calls `backup_ensure` after mount, so launch is never blocked.
- Accessibility: roving tab index in the page tree, labelled controls, Escape
  closes Settings, reduced-motion CSS, `aria-live` save state, `role`/`aria`
  attributes on trees, dialogs, and lists.
- Docs: `docs/user-guide.md`, `CONTRIBUTING.md`, `SECURITY.md`, issue templates,
  README status/privacy sections, `docs/perf.md` re-measured.

## Error-state audit (design §14)

| State | Where it is handled | What the user sees |
| --- | --- | --- |
| Save rev mismatch | `PageStore.flush` → `AppError::Conflict` | banner, local text kept, Retry reloads the revision |
| Disk full / read-only | `AppError::ReadOnly`, save failure | persistent banner, retry, export still works |
| Missing library | `library_state` error | onboarding with the error and recent libraries |
| Corrupt database | `PRAGMA quick_check` failure | read-only recovery mode with an explanation |
| Keychain denied / missing | `AppError::Keychain`, `AiError::MissingKey` | Settings shows the state; AI actions explain what is missing |
| Provider timeout | `AiError::Timeout` | panel error, nothing applied |
| Invalid AI line | validators | counted as skipped, valid lines kept |
| Plan invariant failure | `validatePlan` | plan rejected, document unchanged, reasons listed |
| Backup restore failure | `backup_restore` | message keeps the safety copy path, library reopens |

## Security pass

- Logging: only the cold-start timing and a config-directory error are printed.
  No page text, prompts, keys, headers, or payloads (`grep` over `src-tauri/src`
  and `src`, 2026-12-05).
- Network: one host, `https://api.deepseek.com` by default, editable only to
  `https://` or `http://localhost`.
- Capabilities: `core:default` and `dialog:default` only.
- Licences: 466 crates, 282 npm packages; everything permissive. `webpki-roots`
  (CDLA-Permissive-2.0), `caniuse-lite` (CC-BY-4.0), `lightningcss` (MPL-2.0,
  build-only) are the only non-MIT-style entries.

## Release artifacts

- `pnpm tauri build --bundles dmg` produced a valid UDZO DMG locally: 6.4 MB
  (44 MB uncompressed), name `Sloth Note_0.1.0_aarch64.dmg`. The Apple Silicon
  app bundle is cleaned after bundling by Tauri, which is expected.
- `.github/workflows/release.yml` builds a universal binary, imports the
  Developer ID certificate, notarizes, staples, uploads the artifact, and
  attaches it to a draft release for `v*` tags. Signing steps are skipped when
  the secrets are absent, so the workflow is runnable today and becomes a real
  release the moment credentials exist.
- The version is still `0.1.0`; bump it to `1.0.0` (Cargo.toml,
  tauri.conf.json, package.json, cask) as part of the release PR.

## Open, and what each needs

- **Apple Developer ID, hardened runtime, universal binary, notarization,
  stapling, GitHub Release, Homebrew cask, `v1.0.0` tag.** Blocked on an
  Apple Developer certificate and release permission. The universal build and
  all workflow steps are written and the unsigned DMG path is proven.
- **VoiceOver basics.** Partial accessibility is in; a screen-reader session has
  not been run.
- **Archive the change and merge delta specs.** Deliberately deferred: archiving
  would assert a shipped v1.
- **Live AI smoke for Review and Refactor**, and the pointer-driven manual
  smoke. Both need a provider key / a human at the keyboard.
