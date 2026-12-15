mod import;
mod search;
mod tree;

use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::db::Database;
use crate::error::{AppError, Result};

pub(crate) use search::index_page;
pub use search::SearchHit;
pub use tree::{DeleteStrategy, MoveTarget};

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
            let position = tree::end_position(tx, parent_id)?;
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
