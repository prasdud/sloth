use std::collections::HashSet;

use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::db::Database;
use crate::error::{AppError, Result};

const KEEP_EXPLICIT_DAYS: i64 = 90;
const KEEP_HOURLY_DAYS: i64 = 7;
const KEEP_DAILY_DAYS: i64 = 90;
const MAX_VERSIONS: i64 = 200;
const MAX_BYTES: i64 = 50 * 1024 * 1024;
const AUTOSAVE_INTERVAL_SECS: i64 = 3600;

pub const SOURCES: [&str; 5] = ["autosave", "manual", "ai_apply", "restore", "import"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Version {
    pub id: String,
    pub page_id: String,
    pub doc_json: String,
    pub markdown_cache: String,
    pub source: String,
    pub created_at: String,
    pub size_bytes: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VersionSummary {
    pub id: String,
    pub source: String,
    pub created_at: String,
    pub size_bytes: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BlockDiff {
    pub added: i64,
    pub removed: i64,
}

pub struct VersionRepository<'a> {
    db: &'a Database,
}

impl<'a> VersionRepository<'a> {
    pub fn new(db: &'a Database) -> Self {
        Self { db }
    }

    pub fn create(
        &self,
        page_id: &str,
        doc_json: &str,
        markdown: &str,
        source: &str,
    ) -> Result<Version> {
        self.create_at(page_id, doc_json, markdown, source, &now())
    }

    /// Testable form: an explicit timestamp instead of "now".
    pub fn create_at(
        &self,
        page_id: &str,
        doc_json: &str,
        markdown: &str,
        source: &str,
        created_at: &str,
    ) -> Result<Version> {
        if !SOURCES.contains(&source) {
            return Err(AppError::InvalidInput(format!(
                "unknown version source: {source}"
            )));
        }

        let version = self.db.with_transaction(|tx| {
            let id = Uuid::now_v7().to_string();
            tx.execute(
                "INSERT INTO page_versions
                    (id, page_id, doc_json, markdown_cache, source, created_at, size_bytes)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    id,
                    page_id,
                    doc_json,
                    markdown,
                    source,
                    created_at,
                    doc_json.len() as i64
                ],
            )?;

            fetch(tx, &id)
        })?;

        self.prune(page_id)?;
        Ok(version)
    }

    pub fn list(&self, page_id: &str, limit: usize) -> Result<Vec<VersionSummary>> {
        let limit = limit.clamp(1, 500) as i64;
        self.db.with_conn(|conn| {
            let mut statement = conn.prepare(
                "SELECT id, source, created_at, size_bytes
                 FROM page_versions
                 WHERE page_id = ?1
                 ORDER BY created_at DESC, rowid DESC
                 LIMIT ?2",
            )?;
            let rows = statement.query_map(params![page_id, limit], |row| {
                Ok(VersionSummary {
                    id: row.get(0)?,
                    source: row.get(1)?,
                    created_at: row.get(2)?,
                    size_bytes: row.get(3)?,
                })
            })?;
            rows.map(|row| row.map_err(AppError::from)).collect()
        })
    }

    pub fn get(&self, version_id: &str) -> Result<Version> {
        self.db.with_conn(|conn| fetch(conn, version_id))
    }

    /// True when an hourly autosave snapshot is due for this page.
    pub fn autosave_due(&self, page_id: &str) -> Result<bool> {
        let last: Option<String> = self.db.with_conn(|conn| {
            conn.query_row(
                "SELECT created_at FROM page_versions
                 WHERE page_id = ?1 AND source = 'autosave'
                 ORDER BY created_at DESC
                 LIMIT 1",
                params![page_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(AppError::from)
        })?;

        let Some(last) = last else {
            return Ok(true);
        };

        let last = chrono::DateTime::parse_from_rfc3339(&last)
            .map_err(|_| AppError::InvalidInput("a stored version has a bad timestamp".into()))?;
        Ok(
            (chrono::Utc::now() - last.with_timezone(&chrono::Utc)).num_seconds()
                >= AUTOSAVE_INTERVAL_SECS,
        )
    }

    /// Applies the retention policy for one page and returns how many rows were
    /// dropped. Only `autosave` rows are ever pruned for volume; explicit
    /// snapshots are kept for 90 days.
    pub fn prune(&self, page_id: &str) -> Result<usize> {
        let now = chrono::Utc::now();
        let explicit_cutoff = iso(now - chrono::Duration::days(KEEP_EXPLICIT_DAYS));
        let hourly_cutoff = iso(now - chrono::Duration::days(KEEP_HOURLY_DAYS));
        let daily_cutoff = iso(now - chrono::Duration::days(KEEP_DAILY_DAYS));

        self.db.with_transaction(|tx| {
            let mut removed = 0usize;

            removed += tx.execute(
                "DELETE FROM page_versions
                 WHERE page_id = ?1
                   AND source IN ('manual','ai_apply','restore')
                   AND created_at < ?2",
                params![page_id, explicit_cutoff],
            )?;

            // Keep the newest autosave of each day for 90 days; anything else
            // older than a week goes.
            let keep_daily = newest_autosave_per_day(tx, page_id, &daily_cutoff)?;
            let stale: Vec<String> = {
                let mut statement = tx.prepare(
                    "SELECT id FROM page_versions
                     WHERE page_id = ?1 AND source = 'autosave' AND created_at < ?2",
                )?;
                let rows = statement.query_map(params![page_id, hourly_cutoff], |row| {
                    row.get::<_, String>(0)
                })?;
                rows.filter_map(|row| row.ok()).collect()
            };

            for id in stale {
                if !keep_daily.contains(&id) {
                    removed +=
                        tx.execute("DELETE FROM page_versions WHERE id = ?1", params![id])?;
                }
            }

            removed += prune_by_count(tx, page_id)?;
            removed += prune_by_bytes(tx, page_id)?;

            Ok(removed)
        })
    }

    /// Launch-time pruning across the whole library.
    pub fn prune_all(&self) -> Result<usize> {
        let pages: Vec<String> = self.db.with_conn(|conn| {
            let mut statement = conn.prepare("SELECT DISTINCT page_id FROM page_versions")?;
            let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
            rows.map(|row| row.map_err(AppError::from)).collect()
        })?;

        let mut removed = 0;
        for page in pages {
            removed += self.prune(&page)?;
        }
        Ok(removed)
    }

    /// Restores a version: snapshots the current document first, then applies
    /// the stored one as a new revision. The stored version is never mutated.
    pub fn restore(&self, version_id: &str) -> Result<crate::library::pages::Page> {
        let version = self.get(version_id)?;
        let pages = super::pages::PageRepository::new(self.db);
        let current = pages.get(&version.page_id)?;

        self.create(
            &current.id,
            &current.doc_json,
            &current.markdown_cache,
            "restore",
        )?;

        let restored = self.db.with_transaction(|tx| {
            let changed = tx.execute(
                "UPDATE pages
                 SET doc_json = ?2, markdown_cache = ?3, updated_at = ?4, rev = rev + 1
                 WHERE id = ?1",
                params![
                    version.page_id,
                    version.doc_json,
                    version.markdown_cache,
                    now()
                ],
            )?;

            if changed == 0 {
                return Err(AppError::NotFound);
            }

            let page = super::pages::fetch(tx, &version.page_id)?;
            super::pages::index_page(tx, &page)?;
            Ok(page)
        })?;

        Ok(restored)
    }

    /// Compares a stored version with the page's current document by block id.
    pub fn diff_with_current(&self, page_id: &str, version_id: &str) -> Result<BlockDiff> {
        let version = self.get(version_id)?;
        let current = self.db.with_conn(|conn| {
            conn.query_row(
                "SELECT doc_json FROM pages WHERE id = ?1",
                params![page_id],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(AppError::from)
        })?;

        let Some(current) = current else {
            return Err(AppError::NotFound);
        };

        let before = block_ids(&version.doc_json);
        let after = block_ids(&current);

        Ok(BlockDiff {
            added: after.difference(&before).count() as i64,
            removed: before.difference(&after).count() as i64,
        })
    }
}

/// Newest `autosave` id for each calendar day at or after `cutoff`.
fn newest_autosave_per_day(
    tx: &rusqlite::Transaction<'_>,
    page_id: &str,
    cutoff: &str,
) -> Result<HashSet<String>> {
    let mut statement = tx.prepare(
        "SELECT id, created_at FROM page_versions
         WHERE page_id = ?1 AND source = 'autosave' AND created_at >= ?2
         ORDER BY created_at DESC",
    )?;
    let rows = statement.query_map(params![page_id, cutoff], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;

    let mut seen_days: HashSet<String> = HashSet::new();
    let mut keep: HashSet<String> = HashSet::new();
    for row in rows.flatten() {
        let day: String = row.1.chars().take(10).collect();
        if seen_days.insert(day) {
            keep.insert(row.0);
        }
    }
    Ok(keep)
}

fn prune_by_count(tx: &rusqlite::Transaction<'_>, page_id: &str) -> Result<usize> {
    let count: i64 = tx.query_row(
        "SELECT COUNT(*) FROM page_versions WHERE page_id = ?1",
        params![page_id],
        |row| row.get(0),
    )?;

    if count <= MAX_VERSIONS {
        return Ok(0);
    }

    let excess = count - MAX_VERSIONS;
    Ok(tx.execute(
        "DELETE FROM page_versions WHERE id IN (
             SELECT id FROM page_versions
             WHERE page_id = ?1
             ORDER BY CASE source WHEN 'autosave' THEN 0 ELSE 1 END, created_at ASC
             LIMIT ?2
         )",
        params![page_id, excess],
    )?)
}

fn prune_by_bytes(tx: &rusqlite::Transaction<'_>, page_id: &str) -> Result<usize> {
    let total: i64 = tx.query_row(
        "SELECT COALESCE(SUM(size_bytes), 0) FROM page_versions WHERE page_id = ?1",
        params![page_id],
        |row| row.get(0),
    )?;

    if total <= MAX_BYTES {
        return Ok(0);
    }

    let mut removed = 0usize;
    let mut remaining = total;

    let candidates: Vec<(String, i64)> = {
        let mut statement = tx.prepare(
            "SELECT id, size_bytes FROM page_versions
             WHERE page_id = ?1 AND source = 'autosave'
             ORDER BY created_at ASC",
        )?;
        let rows = statement.query_map(params![page_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })?;
        rows.filter_map(|row| row.ok()).collect()
    };

    for (id, size) in candidates {
        if remaining <= MAX_BYTES {
            break;
        }
        removed += tx.execute("DELETE FROM page_versions WHERE id = ?1", params![id])?;
        remaining -= size;
    }

    Ok(removed)
}

fn block_ids(doc_json: &str) -> HashSet<String> {
    let mut ids = HashSet::new();
    let Ok(value) = serde_json::from_str::<serde_json::Value>(doc_json) else {
        return ids;
    };

    fn walk(node: &serde_json::Value, ids: &mut HashSet<String>) {
        if let Some(object) = node.as_object() {
            if let Some(id) = object
                .get("attrs")
                .and_then(|attrs| attrs.get("blockId"))
                .and_then(|id| id.as_str())
            {
                ids.insert(id.to_string());
            }
            if let Some(children) = object.get("content").and_then(|value| value.as_array()) {
                for child in children {
                    walk(child, ids);
                }
            }
        }
    }

    walk(&value, &mut ids);
    ids
}

fn fetch(conn: &Connection, version_id: &str) -> Result<Version> {
    conn.query_row(
        "SELECT id, page_id, doc_json, markdown_cache, source, created_at, size_bytes
         FROM page_versions WHERE id = ?1",
        params![version_id],
        |row| {
            Ok(Version {
                id: row.get(0)?,
                page_id: row.get(1)?,
                doc_json: row.get(2)?,
                markdown_cache: row.get(3)?,
                source: row.get(4)?,
                created_at: row.get(5)?,
                size_bytes: row.get(6)?,
            })
        },
    )
    .optional()?
    .ok_or(AppError::NotFound)
}

fn now() -> String {
    crate::db::migrations::now_iso8601()
}

fn iso(time: chrono::DateTime<chrono::Utc>) -> String {
    time.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}
