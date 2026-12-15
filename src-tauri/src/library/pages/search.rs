use rusqlite::{params, Connection};

use crate::error::{AppError, Result};

use super::PageRepository;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchHit {
    pub page_id: String,
    pub title: String,
    pub excerpt: String,
}

impl<'a> PageRepository<'a> {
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

pub(crate) fn index_page(conn: &Connection, page: &super::Page) -> Result<()> {
    deindex_page(conn, &page.id)?;
    conn.execute(
        "INSERT INTO pages_fts (page_id, title, body) VALUES (?1, ?2, ?3)",
        params![page.id, page.title, page.markdown_cache],
    )?;
    Ok(())
}

pub(super) fn deindex_page(conn: &Connection, page_id: &str) -> Result<()> {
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
