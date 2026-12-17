# Sloth Note — Project Context

This file is the short context loaded before working on the project. The full
agent contract lives in [`../AGENTS.md`](../AGENTS.md). The active v1 change
lives in [`changes/v1-foundation/`](changes/v1-foundation/).

## What it is

A local-first macOS writing app for unstructured brain dumps. The user writes
freely, then runs one of two editorial modes:

- **Review (passive):** margin comments on the user's text. No edits.
- **Refactor (active):** reorder/group/cut existing blocks into an outline plus
  a cut pile. Short structural labels only; never new prose.

Core promise: **the prose is always the user's.** No generated sentences, no
chat, no rewriting.

## Stack

- Tauri v2 (2.13.x), Rust
- SolidJS + TypeScript (strict) + Tailwind CSS
- Tiptap 3.35.x (ProseMirror), `@tiptap/markdown`
- SQLite via `rusqlite`, WAL mode, single writer in Rust
- DeepSeek via an OpenAI-compatible API, behind a Rust provider trait
- macOS Keychain for API keys

## Storage in one sentence

SQLite (`~/Documents/Sloth Note/sloth-note.db`) is the source of truth for
pages, block-aware document JSON, annotations, cuts, and versions; Markdown is a
first-class export/import format, never a second source of truth.

## v1 boundaries

In: page tree with drag-to-nest, Tiptap block editor, slash commands, autosave,
Review, Refactor, version history, Markdown import/export, automatic backups,
DeepSeek BYOK, named themes (Eden White default, Eden Green dark), notarized
DMG + Homebrew cask.

Out: accounts, sync, collaboration, plugins, backlinks, databases/views,
attachments/images, math, footnotes, mobile, built-in dictation, AI chat,
AI-generated prose, top tabs.

## Conventions

- Work phase by phase; see `changes/v1-foundation/tasks.md`.
- One phase per PR. Update the spec before changing behavior.
- Rust owns the database, network, and Keychain. The frontend only uses typed
  Tauri commands/channels.
- All AI output is validated JSONL. Unknown block IDs and prose fields are
  rejected.
- No telemetry. Never log page text or API keys.
- Bundled themes are one CSS file each in `src/app/themes/`; there is no
  follow-system preference. See `docs/themes.md`.
- Performance budgets are in `AGENTS.md` §8.

## OpenSpec workflow

- `specs/` holds the current truth, organized by capability. It is populated
  when a change is archived.
- `changes/v1-foundation/` holds the v1 proposal, design, tasks, and delta
  specs.
- After v1 ships, archive the change and merge its delta specs into `specs/`.
