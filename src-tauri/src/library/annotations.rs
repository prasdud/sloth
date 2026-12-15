use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::db::Database;
use crate::error::{AppError, Result};

pub const ROLES: [&str; 4] = ["inaccurate", "off_topic", "needs_source", "weak_claim"];
pub const FLAG_ROLES: [&str; 4] = ["core_thesis", "go_deeper", "tangent", "unverified"];
pub const STATUSES: [&str; 4] = ["open", "resolved", "dismissed", "orphaned"];
const MAX_REASON_CHARS: usize = 160;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Annotation {
    pub id: String,
    pub page_id: String,
    pub block_id: String,
    pub kind: String,
    pub role: String,
    pub reason: String,
    pub quote: String,
    pub prefix: String,
    pub suffix: String,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewFlag {
    pub block_id: String,
    pub role: String,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewComment {
    pub block_id: String,
    pub role: String,
    pub reason: String,
    pub quote: String,
    pub prefix: String,
    pub suffix: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AnchorUpdate {
    pub id: String,
    pub block_id: String,
    pub prefix: String,
    pub suffix: String,
}

pub struct AnnotationRepository<'a> {
    db: &'a Database,
}

impl<'a> AnnotationRepository<'a> {
    pub fn new(db: &'a Database) -> Self {
        Self { db }
    }

    pub fn list(&self, page_id: &str) -> Result<Vec<Annotation>> {
        self.db.with_conn(|conn| {
            let mut statement = conn.prepare(
                "SELECT id, page_id, block_id, kind, role, reason, quote, prefix, suffix,
                        status, created_at, updated_at
                 FROM annotations
                 WHERE page_id = ?1
                 ORDER BY created_at ASC, rowid ASC",
            )?;
            let rows = statement.query_map(params![page_id], map_annotation)?;
            rows.map(|row| row.map_err(AppError::from)).collect()
        })
    }

    /// Replaces the open comments for a page in one transaction. Resolved and
    /// dismissed comments are user history and are kept.
    pub fn replace_comments(
        &self,
        page_id: &str,
        comments: &[NewComment],
    ) -> Result<Vec<Annotation>> {
        for comment in comments {
            if !ROLES.contains(&comment.role.as_str()) {
                return Err(AppError::InvalidInput(format!(
                    "unknown review role: {}",
                    comment.role
                )));
            }
            if comment.reason.trim().is_empty()
                || comment.reason.chars().count() > MAX_REASON_CHARS
                || comment.reason.contains('\n')
            {
                return Err(AppError::InvalidInput(
                    "a comment reason must be one line, 1–160 characters".into(),
                ));
            }
        }

        self.db.with_transaction(|tx| {
            tx.execute(
                "DELETE FROM annotations WHERE page_id = ?1 AND kind = 'comment' AND status = 'open'",
                params![page_id],
            )?;

            let now = crate::db::migrations::now_iso8601();
            for comment in comments {
                tx.execute(
                    "INSERT INTO annotations
                        (id, page_id, block_id, kind, role, reason, quote, prefix, suffix,
                         status, created_at, updated_at)
                     VALUES (?1, ?2, ?3, 'comment', ?4, ?5, ?6, ?7, ?8, 'open', ?9, ?9)",
                    params![
                        Uuid::now_v7().to_string(),
                        page_id,
                        comment.block_id,
                        comment.role,
                        comment.reason,
                        comment.quote,
                        comment.prefix,
                        comment.suffix,
                        now
                    ],
                )?;
            }

            list( tx, page_id)
        })
    }

    /// Replaces the open refactor flags for a page. Comments are untouched:
    /// flags and comments share the table but have separate lifecycles.
    pub fn replace_flags(&self, page_id: &str, flags: &[NewFlag]) -> Result<Vec<Annotation>> {
        for flag in flags {
            if !FLAG_ROLES.contains(&flag.role.as_str()) {
                return Err(AppError::InvalidInput(format!(
                    "unknown refactor role: {}",
                    flag.role
                )));
            }
            if flag.reason.trim().is_empty()
                || flag.reason.chars().count() > MAX_REASON_CHARS
                || flag.reason.contains('\n')
            {
                return Err(AppError::InvalidInput(
                    "a flag reason must be one line, 1-160 characters".into(),
                ));
            }
        }

        self.db.with_transaction(|tx| {
            tx.execute(
                "DELETE FROM annotations WHERE page_id = ?1 AND kind = 'flag' AND status = 'open'",
                params![page_id],
            )?;

            let now = crate::db::migrations::now_iso8601();
            for flag in flags {
                tx.execute(
                    "INSERT INTO annotations
                        (id, page_id, block_id, kind, role, reason, quote, prefix, suffix,
                         status, created_at, updated_at)
                     VALUES (?1, ?2, ?3, 'flag', ?4, ?5, '', '', '', 'open', ?6, ?6)",
                    params![
                        Uuid::now_v7().to_string(),
                        page_id,
                        flag.block_id,
                        flag.role,
                        flag.reason,
                        now
                    ],
                )?;
            }

            list(tx, page_id)
        })
    }

    /// Moves open comment anchors after blocks were split or reordered.
    pub fn update_anchors(
        &self,
        page_id: &str,
        updates: &[AnchorUpdate],
    ) -> Result<Vec<Annotation>> {
        for update in updates {
            if update.id.trim().is_empty() || update.block_id.trim().is_empty() {
                return Err(AppError::InvalidInput(
                    "an anchor update needs an annotation id and block id".into(),
                ));
            }
        }

        self.db.with_transaction(|tx| {
            let now = crate::db::migrations::now_iso8601();
            for update in updates {
                let changed = tx.execute(
                    "UPDATE annotations
                     SET block_id = ?3, prefix = ?4, suffix = ?5, updated_at = ?6
                     WHERE id = ?1 AND page_id = ?2 AND kind = 'comment'",
                    params![
                        update.id,
                        page_id,
                        update.block_id,
                        update.prefix,
                        update.suffix,
                        now
                    ],
                )?;
                if changed == 0 {
                    return Err(AppError::NotFound);
                }
            }
            list(tx, page_id)
        })
    }

    pub fn set_status(&self, id: &str, status: &str) -> Result<Annotation> {
        if !STATUSES.contains(&status) {
            return Err(AppError::InvalidInput(format!(
                "unknown annotation status: {status}"
            )));
        }

        self.db.with_transaction(|tx| {
            let now = crate::db::migrations::now_iso8601();
            let changed = tx.execute(
                "UPDATE annotations SET status = ?2, updated_at = ?3 WHERE id = ?1",
                params![id, status, now],
            )?;

            if changed == 0 {
                return Err(AppError::NotFound);
            }

            fetch(tx, id)
        })
    }
}

fn map_annotation(row: &rusqlite::Row<'_>) -> rusqlite::Result<Annotation> {
    Ok(Annotation {
        id: row.get(0)?,
        page_id: row.get(1)?,
        block_id: row.get(2)?,
        kind: row.get(3)?,
        role: row.get(4)?,
        reason: row.get(5)?,
        quote: row.get(6)?,
        prefix: row.get(7)?,
        suffix: row.get(8)?,
        status: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
    })
}

fn fetch(conn: &Connection, id: &str) -> Result<Annotation> {
    conn.query_row(
        "SELECT id, page_id, block_id, kind, role, reason, quote, prefix, suffix,
                status, created_at, updated_at
         FROM annotations WHERE id = ?1",
        params![id],
        map_annotation,
    )
    .optional()?
    .ok_or(AppError::NotFound)
}

fn list(conn: &Connection, page_id: &str) -> Result<Vec<Annotation>> {
    let mut statement = conn.prepare(
        "SELECT id, page_id, block_id, kind, role, reason, quote, prefix, suffix,
                status, created_at, updated_at
         FROM annotations
         WHERE page_id = ?1
         ORDER BY created_at ASC, rowid ASC",
    )?;
    let rows = statement.query_map(params![page_id], map_annotation)?;
    rows.map(|row| row.map_err(AppError::from)).collect()
}
