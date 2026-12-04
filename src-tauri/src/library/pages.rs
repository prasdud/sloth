use rusqlite::{params, Connection, OptionalExtension, Transaction};
use uuid::Uuid;

use crate::db::Database;
use crate::error::{AppError, Result};

use super::fractional;

pub const UNTITLED: &str = "Untitled";
pub const EMPTY_DOC: &str = r#"{"type":"doc","content":[{"type":"paragraph"}]}"#;
const MAX_TITLE_CHARS: usize = 200;
const MAX_DOC_BYTES: usize = 8 * 1024 * 1024;
const MAX_MARKDOWN_BYTES: usize = 8 * 1024 * 1024;

const COLUMNS: &str = "id, parent_id, position, title, doc_json, markdown_cache, \
                       created_at, updated_at, rev, deleted_at";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Page {
    pub id: String,
    pub parent_id: Option<String>,
    pub position: String,
    pub title: String,
    pub doc_json: String,
    pub markdown_cache: String,
    pub created_at: String,
    pub updated_at: String,
    pub rev: i64,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SaveResult {
    pub rev: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchHit {
    pub page_id: String,
    pub title: String,
    pub excerpt: String,
}

/// What happens to a page's children when the page is deleted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeleteStrategy {
    MoveChildrenUp,
    DeleteSubtree,
}

impl DeleteStrategy {
    pub fn parse(value: &str) -> Result<Self> {
        match value {
            "move_children_up" => Ok(Self::MoveChildrenUp),
            "delete_subtree" => Ok(Self::DeleteSubtree),
            other => Err(AppError::InvalidInput(format!(
                "unknown delete strategy: {other}"
            ))),
        }
    }
}

/// Where a moved page lands relative to an existing page.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MoveTarget {
    Before(String),
    After(String),
    Inside(String),
}

impl MoveTarget {
    pub fn parse(relation: &str, page_id: &str) -> Result<Self> {
        match relation {
            "before" => Ok(Self::Before(page_id.to_string())),
            "after" => Ok(Self::After(page_id.to_string())),
            "inside" => Ok(Self::Inside(page_id.to_string())),
            other => Err(AppError::InvalidInput(format!(
                "unknown move relation: {other}"
            ))),
        }
    }
}

pub struct PageRepository<'a> {
    db: &'a Database,
}

impl<'a> PageRepository<'a> {
    pub fn new(db: &'a Database) -> Self {
        Self { db }
    }

    pub fn create(&self, parent_id: Option<&str>, title: &str) -> Result<Page> {
        let title = normalise_title(title);
        self.db.with_transaction(|tx| {
            if let Some(parent) = parent_id {
                ensure_live(tx, parent)?;
            }
            let position = end_position(tx, parent_id)?;
            let now = crate::db::migrations::now_iso8601();
            let id = Uuid::now_v7().to_string();

            tx.execute(
                "INSERT INTO pages (id, parent_id, position, title, doc_json, markdown_cache,
                                    created_at, updated_at, rev)
                 VALUES (?1, ?2, ?3, ?4, ?5, '', ?6, ?6, 1)",
                params![id, parent_id, position, title, EMPTY_DOC, now],
            )?;

            let page = fetch(tx, &id)?;
            index_page(tx, &page)?;
            Ok(page)
        })
    }

    /// Imports one page. A supplied id is kept when it is free (so exports
    /// round-trip), otherwise a new UUIDv7 is generated. One page per
    /// transaction, so a bad file in a batch cannot roll back good ones.
    pub fn import(
        &self,
        id: Option<&str>,
        parent_id: Option<&str>,
        title: &str,
        doc_json: &str,
        markdown: &str,
    ) -> Result<(Page, bool)> {
        validate_document(doc_json, markdown)?;
        let title = normalise_title(title);

        let (page, keep_requested) = self.db.with_transaction(|tx| {
            if let Some(parent) = parent_id {
                ensure_live(tx, parent)?;
            }

            let requested = id
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string);
            let keep_requested = match requested.as_deref() {
                Some(candidate) => !page_exists(tx, candidate)?,
                None => false,
            };
            let page_id = match (&requested, keep_requested) {
                (Some(candidate), true) => candidate.clone(),
                _ => Uuid::now_v7().to_string(),
            };

            let position = end_position(tx, parent_id)?;
            let now = crate::db::migrations::now_iso8601();
            tx.execute(
                "INSERT INTO pages (id, parent_id, position, title, doc_json, markdown_cache,
                                    created_at, updated_at, rev)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, 1)",
                params![page_id, parent_id, position, title, doc_json, markdown, now],
            )?;

            let page = fetch(tx, &page_id)?;
            index_page(tx, &page)?;
            Ok((page, keep_requested))
        })?;

        super::versions::VersionRepository::new(self.db).create(
            &page.id,
            &page.doc_json,
            &page.markdown_cache,
            "import",
        )?;

        Ok((page, keep_requested))
    }

    pub fn get(&self, id: &str) -> Result<Page> {
        self.db.with_conn(|conn| fetch(conn, id))
    }

    /// Every live page, flat. The UI nests them by `parent_id`; keeping this
    /// flat avoids sending a deeply nested payload over IPC.
    pub fn list_live(&self) -> Result<Vec<Page>> {
        self.db.with_conn(|conn| {
            let mut statement = conn.prepare(&format!(
                "SELECT {COLUMNS} FROM pages
                 WHERE deleted_at IS NULL
                 ORDER BY parent_id IS NOT NULL, parent_id, position, created_at"
            ))?;
            let rows = statement.query_map([], map_page)?;
            rows.map(|row| row.map_err(AppError::from)).collect()
        })
    }

    pub fn children(&self, parent_id: Option<&str>) -> Result<Vec<Page>> {
        self.db.with_conn(|conn| {
            let mut statement = conn.prepare(&format!(
                "SELECT {COLUMNS} FROM pages
                 WHERE deleted_at IS NULL AND parent_id IS ?1
                 ORDER BY position"
            ))?;
            let rows = statement.query_map(params![parent_id], map_page)?;
            rows.map(|row| row.map_err(AppError::from)).collect()
        })
    }

    pub fn rename(&self, id: &str, title: &str) -> Result<Page> {
        let title = normalise_title(title);
        self.db.with_transaction(|tx| {
            let now = crate::db::migrations::now_iso8601();
            tx.execute(
                "UPDATE pages SET title = ?2, updated_at = ?3 WHERE id = ?1",
                params![id, title, now],
            )?;
            let renamed = fetch(tx, id)?;
            // Keep the search row in step with the new title.
            index_page(tx, &renamed)?;
            Ok(renamed)
        })
    }

    /// Writes the document and its Markdown cache in one transaction, gated on
    /// the caller's expected revision so a stale write can never overwrite a
    /// newer one.
    pub fn save(
        &self,
        id: &str,
        expected_rev: i64,
        doc_json: &str,
        markdown: &str,
    ) -> Result<SaveResult> {
        validate_document(doc_json, markdown)?;

        let result = self.db.with_transaction(|tx| {
            let current = fetch(tx, id)?;
            if current.deleted_at.is_some() {
                return Err(AppError::InvalidInput(
                    "cannot save a page that is in the trash".into(),
                ));
            }
            if current.rev != expected_rev {
                return Err(AppError::Conflict {
                    current_rev: current.rev,
                });
            }

            let now = crate::db::migrations::now_iso8601();
            let changed = tx.execute(
                "UPDATE pages
                 SET doc_json = ?2, markdown_cache = ?3, updated_at = ?4, rev = rev + 1
                 WHERE id = ?1 AND rev = ?5",
                params![id, doc_json, markdown, now, expected_rev],
            )?;

            if changed == 0 {
                return Err(AppError::Conflict {
                    current_rev: fetch(tx, id)?.rev,
                });
            }

            let saved = fetch(tx, id)?;
            index_page(tx, &saved)?;
            Ok(SaveResult {
                rev: saved.rev,
                updated_at: saved.updated_at,
            })
        })?;

        // Hourly autosave snapshots are written outside the save transaction so
        // a retention failure cannot roll back the user's document.
        let versions = super::versions::VersionRepository::new(self.db);
        if versions.autosave_due(id)? {
            let page = self.get(id)?;
            versions.create(id, &page.doc_json, &page.markdown_cache, "autosave")?;
        }

        Ok(result)
    }

    pub fn duplicate(&self, id: &str) -> Result<Page> {
        self.db.with_transaction(|tx| {
            let source = fetch(tx, id)?;
            if source.deleted_at.is_some() {
                return Err(AppError::InvalidInput(
                    "cannot duplicate a page from the trash".into(),
                ));
            }

            let position = position_after(tx, source.parent_id.as_deref(), &source.position)?;
            let copy = insert_copy(tx, &source, source.parent_id.as_deref(), &position)?;
            copy_children(tx, &source.id, &copy.id)?;
            Ok(copy)
        })
    }

    /// Soft-deletes a page and returns the ids that moved to the trash.
    pub fn soft_delete(&self, id: &str, strategy: DeleteStrategy) -> Result<Vec<String>> {
        self.db.with_transaction(|tx| {
            let page = fetch(tx, id)?;
            if page.deleted_at.is_some() {
                return Ok(vec![page.id]);
            }
            let now = crate::db::migrations::now_iso8601();

            let affected = match strategy {
                DeleteStrategy::MoveChildrenUp => {
                    let children = live_children(tx, &page.id)?;
                    let mut previous =
                        last_position(tx, page.parent_id.as_deref(), Some(&page.id))?;
                    for child in children {
                        let position = fractional::between(previous.as_deref(), None)?;
                        tx.execute(
                            "UPDATE pages SET parent_id = ?2, position = ?3 WHERE id = ?1",
                            params![child.id, page.parent_id, position],
                        )?;
                        previous = Some(position);
                    }
                    vec![page.id.clone()]
                }
                DeleteStrategy::DeleteSubtree => {
                    let ids = subtree_ids(tx, &page.id)?;
                    for affected_id in &ids {
                        tx.execute(
                            "UPDATE pages SET deleted_at = ?2 WHERE id = ?1",
                            params![affected_id, now],
                        )?;
                    }
                    ids
                }
            };

            tx.execute(
                "UPDATE pages SET deleted_at = ?2 WHERE id = ?1",
                params![id, now],
            )?;

            for affected_id in &affected {
                deindex_page(tx, affected_id)?;
            }

            Ok(affected)
        })
    }

    pub fn restore(&self, id: &str) -> Result<Page> {
        self.db.with_transaction(|tx| {
            let page = fetch(tx, id)?;
            if page.deleted_at.is_none() {
                return Ok(page);
            }

            let parent_alive = match page.parent_id.as_deref() {
                Some(parent) => is_live(tx, parent)?,
                None => false,
            };

            let (parent_id, position) = if parent_alive {
                let taken = position_taken(tx, page.parent_id.as_deref(), &page.position, id)?;
                let position = if taken {
                    end_position(tx, page.parent_id.as_deref())?
                } else {
                    page.position.clone()
                };
                (page.parent_id.clone(), position)
            } else {
                // The parent is gone: restore at the root rather than orphaning.
                (None, end_position(tx, None)?)
            };

            tx.execute(
                "UPDATE pages
                 SET deleted_at = NULL, parent_id = ?2, position = ?3
                 WHERE id = ?1",
                params![id, parent_id, position],
            )?;

            let restored = fetch(tx, id)?;
            index_page(tx, &restored)?;
            Ok(restored)
        })
    }

    pub fn purge(&self, id: &str) -> Result<()> {
        self.db.with_transaction(|tx| {
            let ids = subtree_ids(tx, id)?;
            for affected_id in &ids {
                deindex_page(tx, affected_id)?;
            }
            // ON DELETE CASCADE removes versions, annotations, cuts, and
            // descendant page rows.
            let removed = tx.execute("DELETE FROM pages WHERE id = ?1", params![id])?;
            if removed == 0 {
                return Err(AppError::NotFound);
            }
            Ok(())
        })
    }

    pub fn trash(&self) -> Result<Vec<Page>> {
        self.db.with_conn(|conn| {
            let mut statement = conn.prepare(&format!(
                "SELECT {COLUMNS} FROM pages
                 WHERE deleted_at IS NOT NULL
                 ORDER BY deleted_at DESC, title"
            ))?;
            let rows = statement.query_map([], map_page)?;
            rows.map(|row| row.map_err(AppError::from)).collect()
        })
    }

    pub fn move_page(&self, id: &str, target: &MoveTarget) -> Result<Page> {
        self.db.with_transaction(|tx| {
            let page = fetch(tx, id)?;
            if page.deleted_at.is_some() {
                return Err(AppError::InvalidInput(
                    "cannot move a page from the trash".into(),
                ));
            }

            let (new_parent, position) = match target {
                MoveTarget::Inside(anchor) => {
                    ensure_live(tx, anchor)?;
                    if anchor == id {
                        return Err(AppError::InvalidInput(
                            "a page cannot contain itself".into(),
                        ));
                    }
                    if is_descendant(tx, anchor, id)? {
                        return Err(AppError::InvalidInput(
                            "a page cannot be moved into its own descendant".into(),
                        ));
                    }
                    (Some(anchor.clone()), end_position(tx, Some(anchor))?)
                }
                MoveTarget::Before(anchor) => {
                    let anchor_page = fetch(tx, anchor)?;
                    let previous = previous_position(
                        tx,
                        anchor_page.parent_id.as_deref(),
                        &anchor_page.position,
                        Some(id),
                    )?;
                    let position =
                        fractional::between(previous.as_deref(), Some(&anchor_page.position))?;
                    (anchor_page.parent_id.clone(), position)
                }
                MoveTarget::After(anchor) => {
                    let anchor_page = fetch(tx, anchor)?;
                    let next = next_position(
                        tx,
                        anchor_page.parent_id.as_deref(),
                        &anchor_page.position,
                        Some(id),
                    )?;
                    let position =
                        fractional::between(Some(&anchor_page.position), next.as_deref())?;
                    (anchor_page.parent_id.clone(), position)
                }
            };

            tx.execute(
                "UPDATE pages SET parent_id = ?2, position = ?3 WHERE id = ?1",
                params![id, new_parent, position],
            )?;

            fetch(tx, id)
        })
    }

    pub fn search(&self, query: &str, limit: usize) -> Result<Vec<SearchHit>> {
        let Some(match_expression) = match_expression(query) else {
            return Ok(Vec::new());
        };
        let limit = limit.clamp(1, 100) as i64;

        self.db.with_conn(|conn| {
            let mut statement = conn.prepare(
                "SELECT pages_fts.page_id,
                        pages.title,
                        snippet(pages_fts, 2, '', '', '…', 12)
                 FROM pages_fts
                 JOIN pages ON pages.id = pages_fts.page_id
                 WHERE pages_fts MATCH ?1 AND pages.deleted_at IS NULL
                 ORDER BY rank
                 LIMIT ?2",
            )?;
            let rows = statement.query_map(params![match_expression, limit], |row| {
                Ok(SearchHit {
                    page_id: row.get(0)?,
                    title: row.get(1)?,
                    excerpt: row.get(2)?,
                })
            })?;
            rows.map(|row| row.map_err(AppError::from)).collect()
        })
    }
}

fn map_page(row: &rusqlite::Row<'_>) -> rusqlite::Result<Page> {
    Ok(Page {
        id: row.get(0)?,
        parent_id: row.get(1)?,
        position: row.get(2)?,
        title: row.get(3)?,
        doc_json: row.get(4)?,
        markdown_cache: row.get(5)?,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
        rev: row.get(8)?,
        deleted_at: row.get(9)?,
    })
}

pub(crate) fn fetch(conn: &Connection, id: &str) -> Result<Page> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM pages WHERE id = ?1"),
        params![id],
        map_page,
    )
    .optional()?
    .ok_or(AppError::NotFound)
}

fn normalise_title(title: &str) -> String {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return UNTITLED.to_string();
    }
    trimmed.chars().take(MAX_TITLE_CHARS).collect()
}

fn validate_document(doc_json: &str, markdown: &str) -> Result<()> {
    if doc_json.len() > MAX_DOC_BYTES {
        return Err(AppError::InvalidInput(
            "the document is larger than 8 MB".into(),
        ));
    }
    if markdown.len() > MAX_MARKDOWN_BYTES {
        return Err(AppError::InvalidInput(
            "the Markdown cache is larger than 8 MB".into(),
        ));
    }
    let value: serde_json::Value = serde_json::from_str(doc_json)
        .map_err(|_| AppError::InvalidInput("doc_json is not valid JSON".into()))?;
    if !value.is_object() {
        return Err(AppError::InvalidInput(
            "doc_json must be a ProseMirror document object".into(),
        ));
    }
    Ok(())
}

fn is_live(conn: &Connection, id: &str) -> Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM pages WHERE id = ?1 AND deleted_at IS NULL)",
        params![id],
        |row| row.get(0),
    )
    .map_err(AppError::from)
}

fn page_exists(conn: &Connection, id: &str) -> Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM pages WHERE id = ?1)",
        params![id],
        |row| row.get(0),
    )
    .map_err(AppError::from)
}

fn ensure_live(conn: &Connection, id: &str) -> Result<()> {
    if is_live(conn, id)? {
        Ok(())
    } else {
        Err(AppError::InvalidInput(
            "the target page does not exist or is in the trash".into(),
        ))
    }
}

fn live_children(conn: &Connection, parent_id: &str) -> Result<Vec<Page>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM pages
         WHERE deleted_at IS NULL AND parent_id = ?1
         ORDER BY position"
    ))?;
    let rows = statement.query_map(params![parent_id], map_page)?;
    rows.map(|row| row.map_err(AppError::from)).collect()
}

fn subtree_ids(conn: &Connection, root: &str) -> Result<Vec<String>> {
    let mut statement = conn.prepare(
        "WITH RECURSIVE subtree(id) AS (
             SELECT id FROM pages WHERE id = ?1
             UNION ALL
             SELECT pages.id FROM pages JOIN subtree ON pages.parent_id = subtree.id
         )
         SELECT id FROM subtree",
    )?;
    let rows = statement.query_map(params![root], |row| row.get::<_, String>(0))?;
    rows.map(|row| row.map_err(AppError::from)).collect()
}

fn is_descendant(conn: &Connection, candidate: &str, ancestor: &str) -> Result<bool> {
    conn.query_row(
        "WITH RECURSIVE subtree(id) AS (
             SELECT id FROM pages WHERE parent_id = ?2
             UNION ALL
             SELECT pages.id FROM pages JOIN subtree ON pages.parent_id = subtree.id
         )
         SELECT EXISTS(SELECT 1 FROM subtree WHERE id = ?1)",
        params![candidate, ancestor],
        |row| row.get(0),
    )
    .map_err(AppError::from)
}

fn last_position(
    conn: &Connection,
    parent_id: Option<&str>,
    exclude: Option<&str>,
) -> Result<Option<String>> {
    conn.query_row(
        "SELECT position FROM pages
         WHERE deleted_at IS NULL AND parent_id IS ?1 AND id IS NOT ?2
         ORDER BY position DESC
         LIMIT 1",
        params![parent_id, exclude],
        |row| row.get(0),
    )
    .optional()
    .map_err(AppError::from)
}

fn end_position(conn: &Connection, parent_id: Option<&str>) -> Result<String> {
    let last = last_position(conn, parent_id, None)?;
    fractional::between(last.as_deref(), None)
}

fn position_after(conn: &Connection, parent_id: Option<&str>, position: &str) -> Result<String> {
    let next = next_position(conn, parent_id, position, None)?;
    fractional::between(Some(position), next.as_deref())
}

fn previous_position(
    conn: &Connection,
    parent_id: Option<&str>,
    position: &str,
    exclude: Option<&str>,
) -> Result<Option<String>> {
    conn.query_row(
        "SELECT position FROM pages
         WHERE deleted_at IS NULL AND parent_id IS ?1 AND position < ?2 AND id IS NOT ?3
         ORDER BY position DESC
         LIMIT 1",
        params![parent_id, position, exclude],
        |row| row.get(0),
    )
    .optional()
    .map_err(AppError::from)
}

fn next_position(
    conn: &Connection,
    parent_id: Option<&str>,
    position: &str,
    exclude: Option<&str>,
) -> Result<Option<String>> {
    conn.query_row(
        "SELECT position FROM pages
         WHERE deleted_at IS NULL AND parent_id IS ?1 AND position > ?2 AND id IS NOT ?3
         ORDER BY position
         LIMIT 1",
        params![parent_id, position, exclude],
        |row| row.get(0),
    )
    .optional()
    .map_err(AppError::from)
}

fn position_taken(
    conn: &Connection,
    parent_id: Option<&str>,
    position: &str,
    exclude: &str,
) -> Result<bool> {
    conn.query_row(
        "SELECT EXISTS(
             SELECT 1 FROM pages
             WHERE deleted_at IS NULL AND parent_id IS ?1 AND position = ?2 AND id <> ?3
         )",
        params![parent_id, position, exclude],
        |row| row.get(0),
    )
    .map_err(AppError::from)
}

fn insert_copy(
    tx: &Transaction<'_>,
    source: &Page,
    parent_id: Option<&str>,
    position: &str,
) -> Result<Page> {
    let id = Uuid::now_v7().to_string();
    let now = crate::db::migrations::now_iso8601();
    tx.execute(
        "INSERT INTO pages (id, parent_id, position, title, doc_json, markdown_cache,
                            created_at, updated_at, rev)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, 1)",
        params![
            id,
            parent_id,
            position,
            source.title,
            source.doc_json,
            source.markdown_cache,
            now
        ],
    )?;

    let copy = fetch(tx, &id)?;
    index_page(tx, &copy)?;
    Ok(copy)
}

fn copy_children(tx: &Transaction<'_>, source_parent: &str, copy_parent: &str) -> Result<()> {
    for child in live_children(tx, source_parent)? {
        let copy = insert_copy(tx, &child, Some(copy_parent), &child.position)?;
        copy_children(tx, &child.id, &copy.id)?;
    }
    Ok(())
}

pub(crate) fn index_page(conn: &Connection, page: &Page) -> Result<()> {
    deindex_page(conn, &page.id)?;
    conn.execute(
        "INSERT INTO pages_fts (page_id, title, body) VALUES (?1, ?2, ?3)",
        params![page.id, page.title, page.markdown_cache],
    )?;
    Ok(())
}

fn deindex_page(conn: &Connection, page_id: &str) -> Result<()> {
    conn.execute("DELETE FROM pages_fts WHERE page_id = ?1", params![page_id])?;
    Ok(())
}

/// Turns free text into a safe FTS5 expression: every token is quoted and
/// prefix-matched, so a user typing `"` or `NEAR(` cannot break the query.
fn match_expression(query: &str) -> Option<String> {
    let tokens: Vec<String> = query
        .split_whitespace()
        .map(|token| {
            token
                .chars()
                .filter(|character| character.is_alphanumeric() || *character == '_')
                .collect::<String>()
        })
        .filter(|token| !token.is_empty())
        .collect();

    if tokens.is_empty() {
        return None;
    }

    Some(
        tokens
            .iter()
            .map(|token| format!("\"{token}\"*"))
            .collect::<Vec<_>>()
            .join(" AND "),
    )
}
