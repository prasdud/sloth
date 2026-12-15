use rusqlite::{params, Connection, OptionalExtension, Transaction};
use uuid::Uuid;

use crate::error::{AppError, Result};

use super::search::deindex_page;
use super::{fetch, index_page, Page, PageRepository, COLUMNS};
use crate::library::fractional;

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

impl<'a> PageRepository<'a> {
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
                Some(parent) => super::is_live(tx, parent)?,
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
                    super::ensure_live(tx, anchor)?;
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
}

fn live_children(conn: &Connection, parent_id: &str) -> Result<Vec<Page>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM pages
         WHERE deleted_at IS NULL AND parent_id = ?1
         ORDER BY position"
    ))?;
    let rows = statement.query_map(params![parent_id], super::map_page)?;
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

pub(super) fn end_position(conn: &Connection, parent_id: Option<&str>) -> Result<String> {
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
    let doc_json = reidentify_blocks(&source.doc_json)?;
    tx.execute(
        "INSERT INTO pages (id, parent_id, position, title, doc_json, markdown_cache,
                            created_at, updated_at, rev)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, 1)",
        params![
            id,
            parent_id,
            position,
            source.title,
            doc_json,
            source.markdown_cache,
            now
        ],
    )?;

    let copy = fetch(tx, &id)?;
    index_page(tx, &copy)?;
    Ok(copy)
}

/// Gives every block in a duplicated document a fresh persistent id. Text and
/// marks are left byte-for-byte identical.
fn reidentify_blocks(doc_json: &str) -> Result<String> {
    let mut value: serde_json::Value = serde_json::from_str(doc_json)
        .map_err(|_| AppError::InvalidInput("doc_json is not valid JSON".into()))?;

    fn walk(node: &mut serde_json::Value) {
        if let Some(object) = node.as_object_mut() {
            if let Some(attrs) = object
                .get_mut("attrs")
                .and_then(|attrs| attrs.as_object_mut())
            {
                if attrs.contains_key("blockId") {
                    attrs.insert(
                        "blockId".to_string(),
                        serde_json::Value::String(Uuid::now_v7().to_string()),
                    );
                }
            }
            if let Some(children) = object
                .get_mut("content")
                .and_then(|content| content.as_array_mut())
            {
                for child in children {
                    walk(child);
                }
            }
        }
    }

    walk(&mut value);
    serde_json::to_string(&value)
        .map_err(|_| AppError::InvalidInput("doc_json could not be serialised".into()))
}

fn copy_children(tx: &Transaction<'_>, source_parent: &str, copy_parent: &str) -> Result<()> {
    for child in live_children(tx, source_parent)? {
        let copy = insert_copy(tx, &child, Some(copy_parent), &child.position)?;
        copy_children(tx, &child.id, &copy.id)?;
    }
    Ok(())
}
