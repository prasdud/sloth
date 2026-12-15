use sloth_note_lib::error::AppError;
use sloth_note_lib::library::annotations::{AnchorUpdate, NewComment, NewFlag};
use sloth_note_lib::library::Library;

struct Fixture {
    _dir: tempfile::TempDir,
    library: Library,
    page_id: String,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("temp dir");
        let library = Library::open(dir.path().join("library")).expect("open library");
        let page = library.pages().create(None, "Draft").expect("page");
        Self {
            _dir: dir,
            library,
            page_id: page.id,
        }
    }
}

fn comment(block: &str, role: &str, reason: &str) -> NewComment {
    NewComment {
        block_id: block.to_string(),
        role: role.to_string(),
        reason: reason.to_string(),
        quote: String::new(),
        prefix: String::new(),
        suffix: String::new(),
    }
}

#[test]
fn replaces_open_comments_but_keeps_resolved_history() {
    let fixture = Fixture::new();
    let annotations = fixture.library.annotations();

    let first = annotations
        .replace_comments(
            &fixture.page_id,
            &[comment("b1", "weak_claim", "No evidence for this.")],
        )
        .expect("first pass");
    assert_eq!(first.len(), 1);

    annotations
        .set_status(&first[0].id, "resolved")
        .expect("resolve");

    let second = annotations
        .replace_comments(
            &fixture.page_id,
            &[
                comment("b2", "needs_source", "Who measured this?"),
                comment("b3", "off_topic", "This belongs elsewhere."),
            ],
        )
        .expect("second pass");

    assert_eq!(second.len(), 3, "resolved history is kept");
    let open = annotations
        .list(&fixture.page_id)
        .expect("list")
        .into_iter()
        .filter(|annotation| annotation.status == "open")
        .count();
    assert_eq!(open, 2);
}

#[test]
fn rejects_unknown_roles_and_bad_reasons() {
    let fixture = Fixture::new();
    let annotations = fixture.library.annotations();

    assert!(annotations
        .replace_comments(&fixture.page_id, &[comment("b1", "rewrite", "x")])
        .is_err());

    assert!(annotations
        .replace_comments(&fixture.page_id, &[comment("b1", "weak_claim", "   ")])
        .is_err());

    assert!(annotations
        .replace_comments(
            &fixture.page_id,
            &[comment("b1", "weak_claim", &"x".repeat(161))],
        )
        .is_err());

    assert!(annotations
        .replace_comments(
            &fixture.page_id,
            &[comment("b1", "weak_claim", "line one\nline two")],
        )
        .is_err());
}

#[test]
fn status_transitions_are_validated_and_persisted() {
    let fixture = Fixture::new();
    let annotations = fixture.library.annotations();
    let saved = annotations
        .replace_comments(
            &fixture.page_id,
            &[comment("b1", "inaccurate", "The figure is wrong.")],
        )
        .expect("pass");

    let dismissed = annotations
        .set_status(&saved[0].id, "dismissed")
        .expect("dismiss");
    assert_eq!(dismissed.status, "dismissed");

    assert!(annotations.set_status(&saved[0].id, "ignored").is_err());
    assert!(matches!(
        annotations.set_status("missing", "resolved"),
        Err(AppError::NotFound)
    ));
}

#[test]
fn an_empty_pass_clears_open_comments() {
    let fixture = Fixture::new();
    let annotations = fixture.library.annotations();

    annotations
        .replace_comments(
            &fixture.page_id,
            &[comment("b1", "weak_claim", "No evidence for this.")],
        )
        .expect("pass");
    annotations
        .replace_comments(&fixture.page_id, &[])
        .expect("clear");

    assert!(annotations.list(&fixture.page_id).expect("list").is_empty());
}

#[test]
fn reanchors_open_comments_after_block_splits() {
    let fixture = Fixture::new();
    let annotations = fixture.library.annotations();
    let saved = annotations
        .replace_comments(
            &fixture.page_id,
            &[NewComment {
                block_id: "old".into(),
                role: "weak_claim".into(),
                reason: "Needs evidence.".into(),
                quote: "second sentence".into(),
                prefix: "first. ".into(),
                suffix: String::new(),
            }],
        )
        .expect("pass");

    let updated = annotations
        .update_anchors(
            &fixture.page_id,
            &[AnchorUpdate {
                id: saved[0].id.clone(),
                block_id: "new-block".into(),
                prefix: String::new(),
                suffix: String::new(),
            }],
        )
        .expect("reanchor");
    let comment = updated
        .into_iter()
        .find(|entry| entry.id == saved[0].id)
        .expect("comment");
    assert_eq!(comment.block_id, "new-block");
    assert_eq!(comment.quote, "second sentence");
    assert_eq!(comment.status, "open");

    assert!(annotations
        .update_anchors(
            &fixture.page_id,
            &[AnchorUpdate {
                id: "missing".into(),
                block_id: "b".into(),
                prefix: String::new(),
                suffix: String::new(),
            }],
        )
        .is_err());
}

#[test]
fn review_does_not_touch_the_document() {
    let fixture = Fixture::new();
    let before = fixture.library.pages().get(&fixture.page_id).expect("page");

    fixture
        .library
        .annotations()
        .replace_comments(
            &fixture.page_id,
            &[comment("b1", "weak_claim", "No evidence for this.")],
        )
        .expect("pass");

    let after = fixture.library.pages().get(&fixture.page_id).expect("page");

    assert_eq!(after.rev, before.rev, "review must never bump rev");
    assert_eq!(after.doc_json, before.doc_json);
    assert_eq!(after.markdown_cache, before.markdown_cache);
}

#[test]
fn flags_replace_without_touching_comments() {
    let fixture = Fixture::new();
    let annotations = fixture.library.annotations();

    annotations
        .replace_comments(
            &fixture.page_id,
            &[comment("b1", "weak_claim", "No evidence for this.")],
        )
        .expect("comment");

    let flag = NewFlag {
        block_id: "b1".into(),
        role: "core_thesis".into(),
        reason: "This is the claim.".into(),
    };

    annotations
        .replace_flags(&fixture.page_id, &[flag])
        .expect("flags");

    let all = annotations.list(&fixture.page_id).expect("list");
    assert_eq!(
        all.iter().filter(|entry| entry.kind == "comment").count(),
        1
    );
    assert_eq!(all.iter().filter(|entry| entry.kind == "flag").count(), 1);

    // A second flags pass replaces only flags.
    annotations
        .replace_flags(&fixture.page_id, &[])
        .expect("clear flags");
    let after = annotations.list(&fixture.page_id).expect("list");
    assert_eq!(
        after.iter().filter(|entry| entry.kind == "comment").count(),
        1
    );
    assert_eq!(after.iter().filter(|entry| entry.kind == "flag").count(), 0);
}

#[test]
fn flags_validate_roles_and_reasons() {
    let fixture = Fixture::new();
    let annotations = fixture.library.annotations();

    assert!(annotations
        .replace_flags(
            &fixture.page_id,
            &[NewFlag {
                block_id: "b1".into(),
                role: "rewrite".into(),
                reason: "x".into(),
            }],
        )
        .is_err());

    assert!(annotations
        .replace_flags(
            &fixture.page_id,
            &[NewFlag {
                block_id: "b1".into(),
                role: "tangent".into(),
                reason: " ".into(),
            }],
        )
        .is_err());
}
