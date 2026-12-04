-- Connection pragmas (WAL, foreign_keys, synchronous) are set when the
-- connection opens, not here: they cannot change inside a transaction, and
-- every migration runs inside one. `schema_migrations` is created by the
-- runner before the first migration is applied.
CREATE TABLE pages (
  id             TEXT PRIMARY KEY,                 -- UUIDv7
  parent_id      TEXT REFERENCES pages(id) ON DELETE CASCADE,
  position       TEXT NOT NULL,                    -- fractional index
  title          TEXT NOT NULL,
  doc_json       TEXT NOT NULL,                    -- ProseMirror JSON
  markdown_cache TEXT NOT NULL DEFAULT '',         -- derived, never edited
  created_at     TEXT NOT NULL,                    -- ISO-8601 UTC
  updated_at     TEXT NOT NULL,
  rev            INTEGER NOT NULL DEFAULT 1,
  deleted_at     TEXT
);

CREATE INDEX pages_parent_position ON pages(parent_id, position)
  WHERE deleted_at IS NULL;
CREATE INDEX pages_updated ON pages(updated_at)
  WHERE deleted_at IS NULL;

CREATE TABLE page_versions (
  id          TEXT PRIMARY KEY,
  page_id     TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  doc_json    TEXT NOT NULL,
  source      TEXT NOT NULL CHECK (source IN
                ('autosave','manual','ai_apply','restore','import')),
  created_at  TEXT NOT NULL,
  size_bytes  INTEGER NOT NULL
);

CREATE INDEX page_versions_page_created
  ON page_versions(page_id, created_at DESC);

CREATE TABLE annotations (
  id          TEXT PRIMARY KEY,
  page_id     TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  block_id    TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('comment','flag')),
  role        TEXT NOT NULL,
  reason      TEXT NOT NULL,
  quote       TEXT NOT NULL DEFAULT '',
  prefix      TEXT NOT NULL DEFAULT '',
  suffix      TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL CHECK (status IN
                ('open','resolved','dismissed','orphaned')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX annotations_page_status ON annotations(page_id, status);

CREATE TABLE cut_blocks (
  id               TEXT PRIMARY KEY,
  page_id          TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  block_json       TEXT NOT NULL,
  source_version   TEXT,
  original_position TEXT,
  created_at       TEXT NOT NULL,
  restored_at      TEXT
);

CREATE INDEX cut_blocks_page ON cut_blocks(page_id, created_at DESC);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE VIRTUAL TABLE pages_fts USING fts5(
  page_id UNINDEXED,
  title,
  body,
  tokenize = 'unicode61'
);
