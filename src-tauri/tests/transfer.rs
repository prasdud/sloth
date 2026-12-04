use std::fs;
use std::path::{Path, PathBuf};

use sloth_note_lib::export::{export_library, export_page, ExportManifest};
use sloth_note_lib::library::pages::EMPTY_DOC;
use sloth_note_lib::library::Library;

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
}

fn body_of(path: &Path) -> String {
    let contents = fs::read_to_string(path).expect("read exported file");
    match contents.split_once("\n---\n") {
        Some((_, rest)) => rest.trim_start_matches('\n').to_string(),
        None => String::new(),
    }
}

#[test]
fn exports_a_tree_with_frontmatter_and_manifest() {
    let fixture = Fixture::new();
    let pages = fixture.library.pages();

    let root = pages.create(None, "Chapter One").expect("root");
    let child = pages.create(Some(&root.id), "Scene").expect("child");
    pages
        .save(
            &child.id,
            child.rev,
            "{\"type\":\"doc\"}",
            "# Scene\n\npineapples everywhere",
        )
        .expect("save");

    let destination = tempfile::tempdir().expect("dest");
    let summary = export_library(&fixture.library, destination.path()).expect("export");

    assert_eq!(summary.pages, 2);

    let root_file = destination.path().join("Chapter One.md");
    let child_file = destination.path().join("Chapter One/Scene.md");
    assert!(root_file.is_file(), "root file missing");
    assert!(child_file.is_file(), "nested file missing");

    let content = fs::read_to_string(&root_file).expect("root content");
    assert!(content.starts_with("---\n"));
    assert!(content.contains(&format!("id: {}", root.id)));
    assert!(content.contains("title: \"Chapter One\""));
    assert!(content.contains("created: "));

    assert!(body_of(&child_file).contains("pineapples everywhere"));

    let manifest: ExportManifest = serde_json::from_str(
        &fs::read_to_string(destination.path().join("manifest.json")).expect("manifest"),
    )
    .expect("parse manifest");
    assert_eq!(manifest.pages.len(), 2);
    assert!(manifest
        .pages
        .iter()
        .any(|page| page.path == "Chapter One/Scene.md" && page.id == child.id));
}

#[test]
fn resolves_filename_collisions_per_directory() {
    let fixture = Fixture::new();
    let pages = fixture.library.pages();
    pages.create(None, "Notes").expect("first");
    pages.create(None, "Notes").expect("second");
    pages.create(None, "Notes").expect("third");

    let destination = tempfile::tempdir().expect("dest");
    export_library(&fixture.library, destination.path()).expect("export");

    assert!(destination.path().join("Notes.md").is_file());
    assert!(destination.path().join("Notes (2).md").is_file());
    assert!(destination.path().join("Notes (3).md").is_file());
}

#[test]
fn export_is_deterministic_and_does_not_touch_the_library() {
    let fixture = Fixture::new();
    let pages = fixture.library.pages();
    let page = pages.create(None, "Stable").expect("page");
    pages
        .save(&page.id, page.rev, "{\"type\":\"doc\"}", "body")
        .expect("save");
    let before = pages.get(&page.id).expect("before").rev;

    let first = tempfile::tempdir().expect("first");
    let second = tempfile::tempdir().expect("second");
    export_library(&fixture.library, first.path()).expect("first export");
    export_library(&fixture.library, second.path()).expect("second export");

    assert_eq!(
        fs::read_to_string(first.path().join("Stable.md")).expect("first body"),
        fs::read_to_string(second.path().join("Stable.md")).expect("second body")
    );
    assert_eq!(pages.get(&page.id).expect("after").rev, before);
}

#[test]
fn imports_keep_their_frontmatter_id_when_free() {
    let fixture = Fixture::new();
    let pages = fixture.library.pages();
    let (page, kept) = pages
        .import(
            Some("0193a5c2-0000-7000-8000-000000000001"),
            None,
            "Imported",
            EMPTY_DOC,
            "imported body",
        )
        .expect("import");

    assert!(kept);
    assert_eq!(page.id, "0193a5c2-0000-7000-8000-000000000001");
    assert_eq!(page.markdown_cache, "imported body");
}

#[test]
fn imports_generate_a_new_id_on_collision() {
    let fixture = Fixture::new();
    let pages = fixture.library.pages();
    let existing = pages.create(None, "Existing").expect("existing");

    let (page, kept) = pages
        .import(Some(&existing.id), None, "Copy", EMPTY_DOC, "body")
        .expect("import");

    assert!(!kept);
    assert_ne!(page.id, existing.id);
    assert_eq!(pages.children(None).expect("roots").len(), 2);
}

#[test]
fn export_then_import_round_trips_titles_and_bodies() {
    let source = Fixture::new();
    let pages = source.library.pages();
    let root = pages.create(None, "Root").expect("root");
    let child = pages.create(Some(&root.id), "Child").expect("child");
    pages
        .save(
            &child.id,
            child.rev,
            "{\"type\":\"doc\"}",
            "keep this text\n\nand this",
        )
        .expect("save");

    let destination = tempfile::tempdir().expect("dest");
    export_library(&source.library, destination.path()).expect("export");

    let manifest: ExportManifest = serde_json::from_str(
        &fs::read_to_string(destination.path().join("manifest.json")).expect("manifest"),
    )
    .expect("parse");

    let target = Fixture::new();
    let target_pages = target.library.pages();
    let mut imported = 0;

    for entry in &manifest.pages {
        let file: PathBuf = destination.path().join(&entry.path);
        let body = body_of(&file);
        let (page, kept) = target_pages
            .import(Some(&entry.id), None, &entry.title, EMPTY_DOC, &body)
            .expect("import");
        assert!(kept, "ids should be free in a fresh library");
        assert_eq!(page.title, entry.title);
        imported += 1;
    }

    assert_eq!(imported, 2);
    let imported_child = target_pages
        .children(None)
        .expect("roots")
        .into_iter()
        .find(|page| page.title == "Child")
        .expect("child page");
    assert_eq!(
        imported_child.markdown_cache.trim_end(),
        "keep this text\n\nand this"
    );
}

#[test]
fn exports_only_the_requested_subtree() {
    let fixture = Fixture::new();
    let pages = fixture.library.pages();

    let kept = pages.create(None, "Kept").expect("kept");
    pages
        .create(Some(&kept.id), "Kept child")
        .expect("kept child");
    pages.create(None, "Sibling").expect("sibling");

    let destination = tempfile::tempdir().expect("dest");
    let summary = export_page(&fixture.library, destination.path(), &kept.id).expect("export");

    assert_eq!(summary.pages, 2);
    assert!(destination.path().join("Kept.md").is_file());
    assert!(destination.path().join("Kept/Kept child.md").is_file());
    assert!(!destination.path().join("Sibling.md").exists());

    let manifest: ExportManifest = serde_json::from_str(
        &fs::read_to_string(destination.path().join("manifest.json")).expect("manifest"),
    )
    .expect("parse");
    assert_eq!(manifest.pages.len(), 2);
}

#[test]
fn exporting_a_missing_page_fails() {
    let fixture = Fixture::new();
    let destination = tempfile::tempdir().expect("dest");
    assert!(export_page(&fixture.library, destination.path(), "missing").is_err());
}

#[test]
fn exports_and_reimports_a_hundred_page_library() {
    let source = Fixture::new();
    let pages = source.library.pages();

    let root = pages.create(None, "Root").expect("root");
    let mut child_ids = Vec::new();
    for index in 0..99 {
        let parent = if index % 10 == 0 {
            Some(root.id.as_str())
        } else {
            None
        };
        let page = pages
            .create(parent, &format!("Page {index}"))
            .expect("page");
        child_ids.push(page.id);
    }

    let destination = tempfile::tempdir().expect("dest");
    let summary = export_library(&source.library, destination.path()).expect("export");
    assert_eq!(summary.pages, 100);

    let manifest: ExportManifest = serde_json::from_str(
        &fs::read_to_string(destination.path().join("manifest.json")).expect("manifest"),
    )
    .expect("parse");
    assert_eq!(manifest.pages.len(), 100);
    let unique_paths: std::collections::HashSet<&String> =
        manifest.pages.iter().map(|page| &page.path).collect();
    assert_eq!(
        unique_paths.len(),
        100,
        "no two pages may share a file path"
    );

    let target = Fixture::new();
    let target_pages = target.library.pages();
    for entry in &manifest.pages {
        let body = body_of(&destination.path().join(&entry.path));
        target_pages
            .import(Some(&entry.id), None, &entry.title, EMPTY_DOC, &body)
            .expect("import");
    }

    assert_eq!(target_pages.children(None).expect("roots").len(), 100);
}
