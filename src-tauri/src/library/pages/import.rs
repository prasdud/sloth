use rusqlite::params;
use uuid::Uuid;

use crate::error::Result;

use super::{
    ensure_live, fetch, index_page, normalise_title, page_exists, tree::end_position,
    validate_document, Page, PageRepository,
};

impl<'a> PageRepository<'a> {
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

        crate::library::versions::VersionRepository::new(self.db).create(
            &page.id,
            &page.doc_json,
            &page.markdown_cache,
            "import",
        )?;

        Ok((page, keep_requested))
    }
}
