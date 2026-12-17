# Sloth Note — user guide

A local-first notebook for people who think by rambling. You dump text, then ask
for editorial structure. **Your prose stays yours**: the AI points at problems
and moves blocks; it never rewrites a sentence.

## Install

v1 ships as a signed, notarized DMG on GitHub Releases and as a Homebrew cask:

```bash
brew install --cask sloth-note
```

Requires macOS 13 or newer.

## First run

1. Sloth Note explains that everything is local and there is no account.
2. Accept the default library at `~/Documents/Sloth Note/`, or choose another
   folder. The folder holds `sloth-note.db` and `backups/`.
3. Write. Pages live in the sidebar tree; drag one page onto another to nest it.

Your library is a normal folder. You can move it, back it up, or point the app at
it later.

## Writing

- `/` opens the block menu (headings, lists, quote, code, table, divider).
- Select text for bold, italic, strikethrough, code, and links.
- `⌘K` searches titles and bodies; `⌘N` new page, `⌘⇧N` child page.
- `⌘S` saves immediately; otherwise edits autosave 500 ms after you stop typing.
- Focus mode dims everything except the block you are in.

## Appearance

Settings → Themes lets you preview and choose a named theme: Eden White by
default, Eden Green, or Vibecoded Purple. The selection applies immediately and
is remembered per library. Sloth Note does not follow the macOS appearance
automatically; pick the theme you want.

## Bring your own key (BYOK)

1. Settings → AI Provider.
2. Paste a DeepSeek API key and press **Save key**. It goes to the macOS
   Keychain, never to the database or a log.
3. Press **Check key** to confirm. Nothing else leaves your Mac except requests
   to the provider you configured.

## Review (passive)

Press **Review** (or `⌘⇧R`). The model adds comments anchored to your blocks:
`inaccurate`, `off_topic`, `needs_source`, `weak_claim`. Resolve or dismiss them.
Review never changes a single character of your text, and the app enforces that.

## Refactor (active)

Press **Refactor** (or `⌘⇧F`) to get a proposed outline. It can:

- reorder your existing blocks,
- cut blocks into a separate pile,
- add short structural labels (≤ 6 words), which stay provisional until you
  accept them,
- flag blocks (`core_thesis`, `go_deeper`, `tangent`, `unverified`).

Apply saves a version first, checks every kept block word-for-word, then applies
as one undoable step. `⌘Z` reverses it. Cut blocks wait in the cut pile; restore
them or export them as `<page>.cuts.md`.

## History

**History** lists saved versions (autosave, manual, AI apply, restore, import).
Preview one, see how many blocks were added or removed, and restore it. Restoring
first saves the current state, so it is always undoable.

## Export and backups

- Settings → Data → **Export library as Markdown…** writes the whole tree with
  frontmatter and a `manifest.json`. One-way: the library is untouched.
- Backups run after launch when the last one is older than a day: a database copy
  and a zipped Markdown export in `backups/`. Seven daily and four weekly are
  kept. **Backup now** is in Settings.
- **Restore** keeps a pre-restore safety copy before replacing the database.

## Privacy

No accounts, no telemetry, no analytics, no crash reporting. The only network
traffic is to the provider you configure. Your notes live in a folder you own.
