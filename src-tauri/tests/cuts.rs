use sloth_note_lib::library::Library;

fn block(text: &str, id: &str) -> String {
    format!(
        "{{\"type\":\"paragraph\",\"attrs\":{{\"blockId\":\"{id}\"}},\"content\":[{{\"type\":\"text\",\"text\":\"{text}\"}}]}}"
    )
}

#[test]
fn stores_previews_restores_and_clears_cut_blocks() {
    let dir = tempfile::tempdir().expect("temp dir");
    let library = Library::open(dir.path()).expect("library");
    let page = library.pages().create(None, "Draft").expect("page");
    let cuts = library.cuts();

    let created = cuts
        .create_many(
            &page.id,
            &[
                block("cut this", "0193a5c2-0000-7000-8000-000000000001"),
                block("and this", "0193a5c2-0000-7000-8000-000000000002"),
            ],
            Some("0193a5c2-0000-7000-8000-0000aaaaaaaaaaaa"),
        )
        .expect("create");

    assert_eq!(created.len(), 2);
    assert_eq!(cuts.list(&page.id).expect("list").len(), 2);

    let restored = cuts.restore(&created[0].id).expect("restore");
    assert!(restored.restored_at.is_some());
    assert_eq!(cuts.list(&page.id).expect("list").len(), 1);

    let markdown = cuts.markdown(&page.id, "Draft").expect("markdown");
    assert!(markdown.contains("# Draft — cut blocks"));
    assert!(markdown.contains("and this"), "remaining cuts are exported");
    assert!(
        !markdown.contains("cut this"),
        "restored cuts are back in the document, not in the pile"
    );
}

#[test]
fn rejects_invalid_block_json() {
    let dir = tempfile::tempdir().expect("temp dir");
    let library = Library::open(dir.path()).expect("library");
    let page = library.pages().create(None, "Draft").expect("page");

    assert!(library
        .cuts()
        .create_many(&page.id, &["not json".to_string()], None)
        .is_err());
}
