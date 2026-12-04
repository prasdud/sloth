use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::db::Database;
use crate::error::{AppError, Result};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CutBlock {
    pub id: String,
    pub page_id: String,
    pub block_json: String,
    pub source_version: Option<String>,
    pub original_position: Option<String>,
    pub created_at: String,
    pub restored_at: Option<String>,
}

pub struct CutRepository<'a> {
    db: &'a Database,
}

impl<'a> CutRepository<'a> {
    pub fn new(db: &'a Database) -> Self {
        Self { db }
    }

    pub fn create_many(
        &self,
        page_id: &str,
        blocks: &[String],
        source_version: Option<&str>,
    ) -> Result<Vec<CutBlock>> {
        self.db.with_transaction(|tx| {
            let now = crate::db::migrations::now_iso8601();
            let mut created = Vec::new();

            for (index, block_json) in blocks.iter().enumerate() {
                serde_json::from_str::<serde_json::Value>(block_json)
                    .map_err(|_| AppError::InvalidInput("a cut block is not valid JSON".into()))?;

                let id = Uuid::now_v7().to_string();
                tx.execute(
                    "INSERT INTO cut_blocks
                        (id, page_id, block_json, source_version, original_position, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![
                        id,
                        page_id,
                        block_json,
                        source_version,
                        index.to_string(),
                        now
                    ],
                )?;
                created.push(fetch(tx, &id)?);
            }

            Ok(created)
        })
    }

    pub fn list(&self, page_id: &str) -> Result<Vec<CutBlock>> {
        self.db.with_conn(|conn| {
            let mut statement = conn.prepare(
                "SELECT id, page_id, block_json, source_version, original_position,
                        created_at, restored_at
                 FROM cut_blocks
                 WHERE page_id = ?1 AND restored_at IS NULL
                 ORDER BY created_at DESC, rowid DESC",
            )?;
            let rows = statement.query_map(params![page_id], map_cut)?;
            rows.map(|row| row.map_err(AppError::from)).collect()
        })
    }

    /// Marks a cut as restored and returns it so the editor can re-insert it.
    pub fn restore(&self, id: &str) -> Result<CutBlock> {
        self.db.with_transaction(|tx| {
            let now = crate::db::migrations::now_iso8601();
            let changed = tx.execute(
                "UPDATE cut_blocks SET restored_at = ?2 WHERE id = ?1 AND restored_at IS NULL",
                params![id, now],
            )?;

            if changed == 0 {
                return Err(AppError::NotFound);
            }
            fetch(tx, id)
        })
    }

    /// Plain Markdown for the cut pile: one paragraph per cut block, no prose.
    pub fn markdown(&self, page_id: &str, title: &str) -> Result<String> {
        let cuts = self.list(page_id)?;
        let mut output = format!("# {title} — cut blocks\n\n");

        for cut in &cuts {
            output.push_str(&block_text(&cut.block_json));
            output.push_str("\n\n");
        }

        Ok(output)
    }
}

fn fetch(conn: &Connection, id: &str) -> Result<CutBlock> {
    conn.query_row(
        "SELECT id, page_id, block_json, source_version, original_position,
                created_at, restored_at
         FROM cut_blocks WHERE id = ?1",
        params![id],
        map_cut,
    )
    .optional()?
    .ok_or(AppError::NotFound)
}

fn map_cut(row: &rusqlite::Row<'_>) -> rusqlite::Result<CutBlock> {
    Ok(CutBlock {
        id: row.get(0)?,
        page_id: row.get(1)?,
        block_json: row.get(2)?,
        source_version: row.get(3)?,
        original_position: row.get(4)?,
        created_at: row.get(5)?,
        restored_at: row.get(6)?,
    })
}

/// Text of a stored block, for previews and the export file.
pub fn block_text(block_json: &str) -> String {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(block_json) else {
        return String::new();
    };

    fn collect(node: &serde_json::Value, out: &mut String) {
        if let Some(text) = node.get("text").and_then(|value| value.as_str()) {
            out.push_str(text);
        }
        if let Some(children) = node.get("content").and_then(|value| value.as_array()) {
            for child in children {
                collect(child, out);
                if child.get("type").and_then(|value| value.as_str()) == Some("paragraph") {
                    out.push('\n');
                }
            }
        }
    }

    let mut text = String::new();
    collect(&value, &mut text);
    text.trim().to_string()
}
