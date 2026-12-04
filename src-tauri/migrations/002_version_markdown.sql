-- Versions keep the Markdown rendering of their document so a restore is exact
-- and history previews do not need to re-serialize.
ALTER TABLE page_versions ADD COLUMN markdown_cache TEXT NOT NULL DEFAULT '';
