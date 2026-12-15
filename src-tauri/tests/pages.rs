use sloth_note_lib::error::AppError;
use sloth_note_lib::library::pages::{DeleteStrategy, MoveTarget, PageRepository};
use sloth_note_lib::library::Library;
use uuid::Uuid;

struct Fixture {
    _dir: tempfile::TempDir,
    library: Library,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("temp dir");
        let library = Library::open(dir.path().join("library")).expect("open library");
        Self { _dir: dir, library }
    }

    fn pages(&self) -> PageRepository<'_> {
        self.library.pages()
    }
}

fn titles(pages: &[sloth_note_lib::library::pages::Page]) -> Vec<&str> {
    pages.iter().map(|page| page.title.as_str()).collect()
}

#[test]
fn creates_pages_in_tree_order() {
    let fixture = Fixture::new();
    let pages = fixture.pages();

    let first = pages.create(None, "First").expect("create first");
    let second = pages.create(None, "Second").expect("create second");
    let child = pages
        .create(Some(&first.id), "Child")
        .expect("create child");

    let roots = pages.children(None).expect("roots");
    assert_eq!(titles(&roots), vec!["First", "Second"]);
    assert_eq!(roots[0].position, first.position);
    assert_eq!(roots[1].position, second.position);

    let children = pages.children(Some(&first.id)).expect("children");
    assert_eq!(titles(&children), vec!["Child"]);
    assert_eq!(children[0].id, child.id);
}

#[test]
fn blank_titles_become_untitled() {
    let fixture = Fixture::new();
    let page = fixture.pages().create(None, "   ").expect("create");
    assert_eq!(page.title, "Untitled");

    let renamed = fixture.pages().rename(&page.id, "").expect("rename");
    assert_eq!(renamed.title, "Untitled");
}

#[test]
fn rename_preserves_identity_and_content() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let page = pages.create(None, "Draft").expect("create");
    pages
        .save(&page.id, page.rev, "{\"type\":\"doc\"}", "body text")
        .expect("save");

    let renamed = pages.rename(&page.id, "Final").expect("rename");

    assert_eq!(renamed.title, "Final");
    assert_eq!(renamed.id, page.id);
    assert_eq!(renamed.position, page.position);
    assert_eq!(renamed.created_at, page.created_at);
}

#[test]
fn save_increments_rev_and_rejects_stale_writes() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let page = pages.create(None, "Draft").expect("create");

    let first = pages
        .save(&page.id, page.rev, "{\"type\":\"doc\"}", "one")
        .expect("first save");
    assert_eq!(first.rev, page.rev + 1);

    let second = pages
        .save(&page.id, first.rev, "{\"type\":\"doc\"}", "two")
        .expect("second save");
    assert_eq!(second.rev, first.rev + 1);

    let stale = pages.save(&page.id, first.rev, "{\"type\":\"doc\"}", "three");
    match stale {
        Err(AppError::Conflict { current_rev }) => assert_eq!(current_rev, second.rev),
        other => panic!("expected conflict, got {other:?}"),
    }

    let stored = pages.get(&page.id).expect("get");
    assert_eq!(stored.markdown_cache, "two", "stale write must not land");
    assert_eq!(stored.rev, second.rev);
}

#[test]
fn save_validates_the_document_payload() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let page = pages.create(None, "Draft").expect("create");

    assert!(pages.save(&page.id, page.rev, "not json", "").is_err());
    assert!(pages.save(&page.id, page.rev, "[1,2,3]", "").is_err());
    assert!(pages
        .save(&page.id, page.rev, "{\"type\":\"doc\"}", "")
        .is_ok());
}

#[test]
fn moves_before_after_and_inside() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let a = pages.create(None, "A").expect("a");
    let b = pages.create(None, "B").expect("b");
    let c = pages.create(None, "C").expect("c");

    pages
        .move_page(&c.id, &MoveTarget::Before(a.id.clone()))
        .expect("move before");
    assert_eq!(
        titles(&pages.children(None).expect("roots")),
        vec!["C", "A", "B"]
    );

    pages
        .move_page(&c.id, &MoveTarget::After(b.id.clone()))
        .expect("move after");
    assert_eq!(
        titles(&pages.children(None).expect("roots")),
        vec!["A", "B", "C"]
    );

    pages
        .move_page(&c.id, &MoveTarget::Inside(a.id.clone()))
        .expect("move inside");
    let roots = pages.children(None).expect("roots");
    assert_eq!(titles(&roots), vec!["A", "B"]);
    let children = pages.children(Some(&a.id)).expect("children");
    assert_eq!(titles(&children), vec!["C"]);
    let moved = pages.get(&c.id).expect("get");
    assert_eq!(moved.parent_id.as_deref(), Some(a.id.as_str()));
}

#[test]
fn rejects_cycles_and_self_parenting() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let parent = pages.create(None, "Parent").expect("parent");
    let child = pages.create(Some(&parent.id), "Child").expect("child");
    let grandchild = pages
        .create(Some(&child.id), "Grandchild")
        .expect("grandchild");

    assert!(pages
        .move_page(&parent.id, &MoveTarget::Inside(parent.id.clone()))
        .is_err());
    assert!(pages
        .move_page(&parent.id, &MoveTarget::Inside(grandchild.id.clone()))
        .is_err());

    let parent_after = pages.get(&parent.id).expect("get parent");
    assert_eq!(
        parent_after.parent_id, None,
        "rejected move must not change the tree"
    );
}

#[test]
fn deleting_with_move_children_up_reparents_them() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let root = pages.create(None, "Root").expect("root");
    let doomed = pages.create(Some(&root.id), "Doomed").expect("doomed");
    let first = pages.create(Some(&doomed.id), "First").expect("first");
    let second = pages.create(Some(&doomed.id), "Second").expect("second");

    let affected = pages
        .soft_delete(&doomed.id, DeleteStrategy::MoveChildrenUp)
        .expect("delete");
    assert_eq!(affected, vec![doomed.id.clone()]);

    let children = pages.children(Some(&root.id)).expect("children");
    assert_eq!(titles(&children), vec!["First", "Second"]);
    assert_eq!(children[0].id, first.id);
    assert_eq!(children[1].id, second.id);
    assert!(pages.get(&doomed.id).expect("get").deleted_at.is_some());
}

#[test]
fn deleting_a_subtree_trashes_descendants_and_search_rows() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let root = pages.create(None, "Keep").expect("root");
    let doomed = pages.create(Some(&root.id), "Doomed").expect("doomed");
    let leaf = pages.create(Some(&doomed.id), "Leaf").expect("leaf");
    pages
        .save(&leaf.id, leaf.rev, "{\"type\":\"doc\"}", "pineapple prose")
        .expect("save leaf");

    let affected = pages
        .soft_delete(&doomed.id, DeleteStrategy::DeleteSubtree)
        .expect("delete subtree");
    assert_eq!(affected.len(), 2);
    assert!(affected.contains(&leaf.id));

    assert_eq!(pages.children(Some(&root.id)).expect("children").len(), 0);
    assert!(pages.search("pineapple", 10).expect("search").is_empty());
    assert_eq!(pages.trash().expect("trash").len(), 2);
}

#[test]
fn restore_returns_a_page_to_its_parent() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let root = pages.create(None, "Root").expect("root");
    let child = pages.create(Some(&root.id), "Child").expect("child");

    pages
        .soft_delete(&child.id, DeleteStrategy::MoveChildrenUp)
        .expect("delete");
    let restored = pages.restore(&child.id).expect("restore");

    assert_eq!(restored.parent_id.as_deref(), Some(root.id.as_str()));
    assert!(restored.deleted_at.is_none());
    assert_eq!(
        titles(&pages.children(Some(&root.id)).expect("children")),
        vec!["Child"]
    );
}

#[test]
fn restore_with_a_missing_parent_falls_back_to_the_root() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let root = pages.create(None, "Root").expect("root");
    let child = pages.create(Some(&root.id), "Child").expect("child");

    pages
        .soft_delete(&child.id, DeleteStrategy::MoveChildrenUp)
        .expect("delete child");
    pages
        .soft_delete(&root.id, DeleteStrategy::MoveChildrenUp)
        .expect("delete parent");

    // Defensive path: a row whose parent vanished (for example after a
    // hand-edited library). Foreign keys are off on this raw connection.
    let conn = rusqlite::Connection::open(fixture.library.db().path()).expect("raw connection");
    conn.execute_batch("PRAGMA foreign_keys = OFF;")
        .expect("pragma");
    conn.execute("DELETE FROM pages WHERE id = ?1", [&root.id])
        .expect("drop parent row");
    drop(conn);

    let restored = pages.restore(&child.id).expect("restore");
    assert_eq!(restored.parent_id, None);
    assert_eq!(titles(&pages.children(None).expect("roots")), vec!["Child"]);
}

#[test]
fn purge_removes_the_row_and_cascades() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let root = pages.create(None, "Root").expect("root");
    let child = pages.create(Some(&root.id), "Child").expect("child");

    pages
        .soft_delete(&root.id, DeleteStrategy::DeleteSubtree)
        .expect("delete");
    pages.purge(&root.id).expect("purge");

    assert!(matches!(pages.get(&root.id), Err(AppError::NotFound)));
    assert!(matches!(pages.get(&child.id), Err(AppError::NotFound)));
    assert!(pages.trash().expect("trash").is_empty());
}

#[test]
fn duplicate_copies_the_subtree_with_new_ids() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let root = pages.create(None, "Root").expect("root");
    let child = pages.create(Some(&root.id), "Child").expect("child");
    pages
        .save(&child.id, child.rev, "{\"type\":\"doc\"}", "body")
        .expect("save child");

    let copy = pages.duplicate(&root.id).expect("duplicate");

    assert_ne!(copy.id, root.id);
    assert_ne!(copy.position, root.position);
    let copy_children = pages.children(Some(&copy.id)).expect("copy children");
    assert_eq!(titles(&copy_children), vec!["Child"]);
    assert_ne!(copy_children[0].id, child.id);
    assert_eq!(copy_children[0].markdown_cache, "body");
}

#[test]
fn duplicate_reidentifies_every_block_and_preserves_content() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let root = pages.create(None, "Root").expect("root");
    let child = pages.create(Some(&root.id), "Child").expect("child");
    let source_doc = r#"{"type":"doc","content":[
        {"type":"paragraph","attrs":{"blockId":"0193a5c2-0000-7000-8000-000000000001"},"content":[{"type":"text","text":"bold prose","marks":[{"type":"bold"}]}]},
        {"type":"bulletList","attrs":{"blockId":"0193a5c2-0000-7000-8000-000000000002"},"content":[
            {"type":"listItem","attrs":{"blockId":"0193a5c2-0000-7000-8000-000000000003"},"content":[
                {"type":"paragraph","attrs":{"blockId":"0193a5c2-0000-7000-8000-000000000004"},"content":[{"type":"text","text":"nested"}]}
            ]}
        ]}
    ]}"#;
    pages
        .save(&root.id, root.rev, source_doc, "bold prose\n\n- nested")
        .expect("save root");
    pages
        .save(&child.id, child.rev, source_doc, "bold prose\n\n- nested")
        .expect("save child");
    let root_before = pages.get(&root.id).expect("root before");
    let child_before = pages.get(&child.id).expect("child before");

    let copy = pages.duplicate(&root.id).expect("duplicate");
    let copy_children = pages.children(Some(&copy.id)).expect("copy children");
    assert_eq!(copy_children.len(), 1);
    let copy_after = pages.get(&copy.id).expect("copy root");
    let copied_child = &copy_children[0];

    for (original, duplicated) in [(&root_before, &copy_after), (&child_before, copied_child)] {
        let old_ids = block_ids(&original.doc_json);
        let new_ids = block_ids(&duplicated.doc_json);
        assert_eq!(old_ids.len(), 4);
        assert_eq!(new_ids.len(), old_ids.len());
        for id in &new_ids {
            assert!(
                !old_ids.contains(id),
                "duplicated block reused original id {id}"
            );
            let parsed = Uuid::parse_str(id).expect("uuid");
            assert_eq!(parsed.get_version_num(), 7, "expected UUIDv7, got {id}");
        }
        assert_ne!(old_ids, new_ids);
        assert_eq!(
            strip_block_ids(&original.doc_json),
            strip_block_ids(&duplicated.doc_json),
            "text and marks must stay identical"
        );
    }
    assert_eq!(copy_after.markdown_cache, root_before.markdown_cache);
    assert_eq!(copied_child.markdown_cache, child_before.markdown_cache);

    // The original pages and their block ids are untouched.
    assert_eq!(
        pages.get(&root.id).expect("root after").doc_json,
        root_before.doc_json
    );
    assert_eq!(
        pages.get(&child.id).expect("child after").doc_json,
        child_before.doc_json
    );
}

fn block_ids(doc_json: &str) -> Vec<String> {
    fn walk(node: &serde_json::Value, ids: &mut Vec<String>) {
        if let Some(id) = node
            .get("attrs")
            .and_then(|attrs| attrs.get("blockId"))
            .and_then(|id| id.as_str())
        {
            ids.push(id.to_string());
        }
        if let Some(children) = node.get("content").and_then(|value| value.as_array()) {
            for child in children {
                walk(child, ids);
            }
        }
    }

    let value: serde_json::Value = serde_json::from_str(doc_json).expect("doc json");
    let mut ids = Vec::new();
    walk(&value, &mut ids);
    ids
}

fn strip_block_ids(doc_json: &str) -> serde_json::Value {
    fn strip(value: &serde_json::Value) -> serde_json::Value {
        match value {
            serde_json::Value::Object(map) => {
                let mut result = serde_json::Map::new();
                for (key, entry) in map {
                    if key == "attrs" {
                        if let Some(attrs) = entry.as_object() {
                            let attrs: serde_json::Map<String, serde_json::Value> = attrs
                                .iter()
                                .filter(|(key, _)| key.as_str() != "blockId")
                                .map(|(key, value)| (key.clone(), value.clone()))
                                .collect();
                            result.insert(key.clone(), serde_json::Value::Object(attrs));
                            continue;
                        }
                    }
                    result.insert(key.clone(), strip(entry));
                }
                serde_json::Value::Object(result)
            }
            serde_json::Value::Array(items) => {
                serde_json::Value::Array(items.iter().map(strip).collect())
            }
            other => other.clone(),
        }
    }

    strip(&serde_json::from_str(doc_json).expect("doc json"))
}

#[test]
fn search_matches_titles_and_bodies_and_ignores_trash() {
    let fixture = Fixture::new();
    let pages = fixture.pages();

    let notes = pages.create(None, "Meeting notes").expect("notes");
    let other = pages.create(None, "Unrelated").expect("other");
    pages
        .save(
            &other.id,
            other.rev,
            "{\"type\":\"doc\"}",
            "we discussed pineapple",
        )
        .expect("save");

    let by_title = pages.search("meeting", 10).expect("title search");
    assert_eq!(by_title.len(), 1);
    assert_eq!(by_title[0].page_id, notes.id);

    let by_body = pages.search("pineapple", 10).expect("body search");
    assert_eq!(by_body.len(), 1);
    assert_eq!(by_body[0].page_id, other.id);
    assert!(by_body[0].excerpt.contains("pineapple"));

    pages
        .soft_delete(&other.id, DeleteStrategy::MoveChildrenUp)
        .expect("delete");
    assert!(pages.search("pineapple", 10).expect("search").is_empty());
}

#[test]
fn search_survives_quotes_and_fts_syntax() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let page = pages.create(None, "Quotes").expect("create");
    pages
        .save(&page.id, page.rev, "{\"type\":\"doc\"}", "quoted words")
        .expect("save");

    // A naive implementation would pass these straight into MATCH and error.
    for query in ["\"", "NEAR(", "*", "quoted\" OR \"words", "-"] {
        let result = pages.search(query, 10);
        assert!(
            result.is_ok(),
            "query {query:?} should not error: {result:?}"
        );
    }

    assert_eq!(pages.search("quoted", 10).expect("search").len(), 1);
    assert!(pages.search("\"\"\"", 10).expect("search").is_empty());
}

#[test]
fn renaming_updates_the_search_index() {
    let fixture = Fixture::new();
    let pages = fixture.pages();
    let page = pages.create(None, "Old title").expect("create");

    pages.rename(&page.id, "Brand new").expect("rename");

    assert!(pages.search("Old", 10).expect("search").is_empty());
    assert_eq!(pages.search("Brand", 10).expect("search").len(), 1);
}

#[test]
fn read_only_databases_refuse_writes() {
    let dir = tempfile::tempdir().expect("temp dir");
    let path = dir.path().join("sloth-note.db");

    {
        let library = Library::open(dir.path()).expect("open");
        library.pages().create(None, "Page").expect("create");
    }

    let read_only = sloth_note_lib::db::Database::open_read_only(&path).expect("read only");
    assert!(read_only.is_read_only());
    assert!(read_only
        .with_write(|conn| {
            conn.execute("DELETE FROM pages", [])?;
            Ok(())
        })
        .is_err());
    assert!(
        read_only
            .with_conn(|conn| {
                let count: i64 =
                    conn.query_row("SELECT COUNT(*) FROM pages", [], |row| row.get(0))?;
                Ok(count)
            })
            .expect("read")
            == 1
    );
}

#[test]
fn settings_round_trip() {
    let fixture = Fixture::new();
    let settings = fixture.library.settings();

    assert_eq!(settings.get("theme").expect("get"), None);
    settings.set("theme", "dark").expect("set");
    assert_eq!(settings.get("theme").expect("get").as_deref(), Some("dark"));
    settings.set("theme", "light").expect("overwrite");
    assert_eq!(
        settings.get("theme").expect("get").as_deref(),
        Some("light")
    );
    settings.delete("theme").expect("delete");
    assert_eq!(settings.get("theme").expect("get"), None);
}
