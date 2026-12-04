# Security

## Reporting a vulnerability

Open a private security advisory on GitHub (Security → Advisories) rather than a
public issue. Include the version, macOS version, and reproduction steps.

## Threat model

Sloth Note is a local-first app. It trusts the local macOS user and the files in
their library; it does not defend against a local attacker who already has the
user's session.

- **At rest:** the SQLite database is unencrypted, the same trust model as local
  Markdown files. FileVault is the at-rest protection. Encryption is a future
  option, not a v1 claim.
- **Secrets:** the DeepSeek API key lives in the macOS Keychain (service
  `app.slothnote.desktop`, account `deepseek`). It is read by Rust on each
  request and never returned to the webview.
- **Network:** exactly one outbound host: the configured provider base URL
  (default `https://api.deepseek.com`). No telemetry, analytics, crash
  reporting, or update pings.
- **Logs:** the app prints two things: the cold-start timing and a config
  directory error. Page text, prompts, keys, headers, and provider payloads are
  never logged. Errors crossing IPC are redacted (`ai/redact.rs`, `lib/errors.ts`).

## Dependency licenses

Audited 2026-12-05 with `cargo metadata` (466 crates) and `pnpm licenses list`
(282 packages). Everything is permissive; the two non-MIT-style entries are data
and file-level licences, not copyleft on our code:

- `webpki-roots` — CDLA-Permissive-2.0 (CA certificate data)
- `caniuse-lite` — CC-BY-4.0 (browser data)
- `lightningcss` — MPL-2.0 (file-level copyleft; used unmodified as a build
  dependency)

Re-run both commands before adding a dependency.

## Webview surface

Tauri capabilities are limited to `core:default` and `dialog:default`. The
webview has no filesystem, shell, or HTTP permissions; all IO goes through typed
Rust commands.
