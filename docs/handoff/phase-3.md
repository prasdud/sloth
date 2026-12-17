# Handoff — Phase 3 (Settings and provider)

The provider path is built and tested up to the network boundary. One task is
blocked on the user: a live DeepSeek call with a real key.

## Verified on 2026-12-05 (macOS 26.5, arm64)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck / lint / format | `pnpm typecheck && pnpm lint && pnpm format:check` | clean |
| Frontend tests | `pnpm test` | 50 passed |
| Frontend build | `pnpm build` | pass |
| Rust tests | `cargo test` | 85 passed (48 unit) |
| Rust fmt / clippy | `cargo fmt --all -- --check`, `cargo clippy --all-targets -- -D warnings` | clean |
| Settings UI | `pnpm tauri dev` | dialog renders: nav, key state, base URL/model, prompts, data, about |

## What was built

Rust (`src-tauri/src/`):

- `security/mod.rs` — `SecretStore` trait, `MacKeychain` (service
  `app.slothnote.desktop`, account `deepseek`), `MemorySecrets` for tests.
  `-25300` (not found) is treated as "no key", not an error.
- `ai/mod.rs` — `LlmProvider` trait, `ChatRequest`, `AiEvent`
  (`started|line|finished|failed|cancelled`), request constants (0.3, 4096
  tokens, 60 s, 8 KB line cap, 4 MB total), and `await_or_cancel()`.
- `ai/deepseek.rs` — OpenAI-compatible adapter: `stream: true`, SSE decoding,
  delta → whole JSONL lines, `[DONE]`, in-stream provider errors, `check_key`.
- `ai/sse.rs` — `SseDecoder`, `ByteBuffer` (no split UTF-8), `LineAssembler`.
- `ai/redact.rs` — strips `sk-`, `key-`, `token-`, and `Bearer` credentials on
  word boundaries.
- `ai/error.rs` — `AiError` with `{ code, message }` serialization.
- `commands/ai.rs` — key status/set/delete, check, provider settings, stream,
  cancel, prompts get/set/reset.
- `prompts.rs` — shipped defaults via `include_str!`, overrides in `settings`,
  "saving the default clears the override".
- `state.rs` — `secrets()` and a single in-flight cancellation token.

Frontend (`src/`):

- `settings/Settings.tsx` — General (library path), Themes (discovered named
  themes), AI Provider (key state, masked key entry, base URL/model, Check key,
  developer stream pane with Cancel), Prompts (edit/save/reset with
  default/custom badge), Data (export), About.
- `lib/ipc.ts` — `ai` namespace incl. `Channel<AiEvent>` wiring.
- Bundled themes live one file per palette in `src/app/themes/`; Eden White is
  the default, Eden Green is dark, and there is no follow-system option (see
  `docs/themes.md`).

## Decisions taken this phase

1. **Rust reassembles JSONL lines.** The provider decodes SSE deltas into
   `Line` events carrying complete lines, so the frontend never has to stitch
   partial JSON. This matches design §7 ("Rust does not interpret semantics")
   while keeping the 8 KB line cap enforceable.
2. **`ai_stream` never rejects; outcomes use the channel.** The invoke promise
   is an acknowledgement, so a failed/cancelled stream is one terminal event,
   not two error surfaces.
3. **Single in-flight stream.** `AppState` holds one cancellation token; starting
   a second stream replaces it. That matches "one AI action at a time" and keeps
   cancel unambiguous.
4. **Key entry is write-only.** No command returns the key; `ai_settings_get`
   returns `keyConfigured` only. The Keychain is read on every request.
5. **Base URL validation** requires `https://` (or `http://localhost` for a
   proxy). This is also the no-telemetry guarantee: there is exactly one
   outbound host.
6. **Prompt overrides treat the shipped default as "no override"**, so a future
   default change is not silently frozen by an old save.
7. **Debug stream pane is temporary** and documented as such; delete it when
   Review/Refactor own the channel.

## Traps for Phase 4 (versioning)

- Version snapshots are written by the *save* path and by AI apply. Do not add a
  second writer: `PageRepository::save` is the only place that knows `rev`.
- `ai_stream` sends `Started` before the HTTP request; a missing key therefore
  arrives as a `failed` event with code `missing_key` and no `started`. Keep
  that ordering if you add events.
- Cancellation currently only takes effect at await points inside the stream
  loop. If you add work outside `await_or_cancel`/`select!`, cancellability is
  lost.
- `LineAssembler` errors on lines > 8 KB and the provider turns that into a
  failed event. Do not relax the cap for Refactor's longer lines; raise
  `MAX_LINE_BYTES` deliberately instead.

## Still open in Phase 3

- **Live key smoke** (blocked on the user): enter a real key, Check key, send a
  test stream, cancel mid-stream.
- The Settings dialog has no Escape-to-close and no focus trap yet; the overlay
  closes on backdrop click.
- No AI action buttons exist yet, so "disable when no key" is only observable in
  Settings until Phase 5.
