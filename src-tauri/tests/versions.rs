use sloth_note_lib::error::AppError;
use sloth_note_lib::library::versions::VersionRepository;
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
        let page = library.pages().create(None, "Draft").expect("create page");
        Self {
            _dir: dir,
            library,
            page_id: page.id,
        }
    }

    fn versions(&self) -> VersionRepository<'_> {
        self.library.versions()
    }
}

fn old(days: i64) -> String {
    let time = chrono::Utc::now() - chrono::Duration::days(days);
    time.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

fn days_ago_at(days: i64, hour: u32) -> String {
    let date = (chrono::Utc::now() - chrono::Duration::days(days)).date_naive();
    let time = date.and_hms_opt(hour, 0, 0).expect("valid time");
    time.and_utc()
        .to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

fn doc(block_id: &str) -> String {
    format!(
        "{{\"type\":\"doc\",\"content\":[{{\"type\":\"paragraph\",\"attrs\":{{\"blockId\":\"{block_id}\"}}}}]}}"
    )
}

#[test]
fn creates_and_lists_versions_newest_first() {
    let fixture = Fixture::new();
    let versions = fixture.versions();

    versions
        .create_at(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-000000000001"),
            "one",
            "manual",
            "2026-12-01T10:00:00Z",
        )
        .expect("first");
    versions
        .create_at(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-000000000002"),
            "two",
            "manual",
            "2026-12-02T10:00:00Z",
        )
        .expect("second");

    let listed = versions.list(&fixture.page_id, 10).expect("list");
    assert_eq!(listed.len(), 2);
    assert_eq!(listed[0].created_at, "2026-12-02T10:00:00Z");
    assert_eq!(listed[0].source, "manual");
}

#[test]
fn rejects_unknown_sources() {
    let fixture = Fixture::new();
    let outcome = fixture.versions().create(
        &fixture.page_id,
        &doc("0193a5c2-0000-7000-8000-000000000001"),
        "",
        "rewrite",
    );
    assert!(outcome.is_err());
}

#[test]
fn saves_the_markdown_rendering_with_the_document() {
    let fixture = Fixture::new();
    let version = fixture
        .versions()
        .create(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-000000000001"),
            "# heading",
            "manual",
        )
        .expect("create");

    let fetched = fixture.versions().get(&version.id).expect("get");
    assert_eq!(fetched.markdown_cache, "# heading");
}

#[test]
fn restore_snapshots_the_current_state_and_applies_the_version() {
    let fixture = Fixture::new();
    let page = fixture.library.pages().get(&fixture.page_id).expect("page");
    fixture
        .library
        .pages()
        .save(
            &page.id,
            page.rev,
            &doc("0193a5c2-0000-7000-8000-0000000000aa"),
            "current text",
        )
        .expect("save");

    let target = fixture
        .versions()
        .create(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-0000000000bb"),
            "old text",
            "manual",
        )
        .expect("version");

    let restored = fixture.versions().restore(&target.id).expect("restore");
    assert_eq!(
        restored.doc_json,
        doc("0193a5c2-0000-7000-8000-0000000000bb")
    );
    assert_eq!(restored.markdown_cache, "old text");

    let versions = fixture.versions().list(&fixture.page_id, 50).expect("list");
    let restore_snapshots = versions
        .iter()
        .filter(|summary| summary.source == "restore")
        .count();
    assert_eq!(
        restore_snapshots, 1,
        "restoring must preserve the previous state"
    );

    // The stored version itself is untouched.
    let stored = fixture.versions().get(&target.id).expect("target");
    assert_eq!(stored.markdown_cache, "old text");
}

#[test]
fn restore_bumps_rev_so_a_stale_editor_cannot_overwrite_it() {
    let fixture = Fixture::new();
    let target = fixture
        .versions()
        .create(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-0000000000cc"),
            "",
            "manual",
        )
        .expect("version");
    let before = fixture
        .library
        .pages()
        .get(&fixture.page_id)
        .expect("page")
        .rev;

    let restored = fixture.versions().restore(&target.id).expect("restore");
    assert_eq!(restored.rev, before + 1);

    let stale = fixture.library.pages().save(
        &fixture.page_id,
        before,
        &doc("0193a5c2-0000-7000-8000-0000000000dd"),
        "stale",
    );
    assert!(matches!(stale, Err(AppError::Conflict { .. })));
}

#[test]
fn hourly_autosave_is_due_after_an_hour() {
    let fixture = Fixture::new();
    let versions = fixture.versions();

    assert!(versions.autosave_due(&fixture.page_id).expect("due"));

    versions
        .create(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-000000000001"),
            "",
            "autosave",
        )
        .expect("autosave");
    assert!(!versions.autosave_due(&fixture.page_id).expect("due"));

    // A page whose only autosave is over an hour old is due again.
    let other = fixture.library.pages().create(None, "Other").expect("page");
    versions
        .create_at(
            &other.id,
            &doc("0193a5c2-0000-7000-8000-000000000002"),
            "",
            "autosave",
            &days_ago_at(1, 9),
        )
        .expect("old autosave");
    assert!(versions.autosave_due(&other.id).expect("due"));
}

#[test]
fn saving_a_page_records_an_hourly_autosave() {
    let fixture = Fixture::new();
    let page = fixture.library.pages().get(&fixture.page_id).expect("page");

    fixture
        .library
        .pages()
        .save(
            &page.id,
            page.rev,
            &doc("0193a5c2-0000-7000-8000-000000000001"),
            "body",
        )
        .expect("save");

    let versions = fixture.versions().list(&fixture.page_id, 10).expect("list");
    assert!(versions.iter().any(|summary| summary.source == "autosave"));
}

#[test]
fn explicit_versions_are_dropped_after_ninety_days() {
    let fixture = Fixture::new();
    let versions = fixture.versions();

    let recent = old(10);
    versions
        .create_at(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-000000000001"),
            "",
            "manual",
            &old(91),
        )
        .expect("old manual");
    versions
        .create_at(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-000000000002"),
            "",
            "manual",
            &recent,
        )
        .expect("recent manual");

    let listed = versions.list(&fixture.page_id, 10).expect("list");
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].created_at, recent);
}

#[test]
fn old_autosaves_are_pruned_but_one_per_day_is_kept() {
    let fixture = Fixture::new();
    let versions = fixture.versions();

    versions
        .create_at(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-000000000001"),
            "",
            "autosave",
            &days_ago_at(30, 9),
        )
        .expect("daily keeper");
    versions
        .create_at(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-000000000002"),
            "",
            "autosave",
            &days_ago_at(30, 15),
        )
        .expect("same day later");
    versions
        .create_at(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-000000000003"),
            "",
            "autosave",
            &days_ago_at(20, 9),
        )
        .expect("other day");

    let listed = versions.list(&fixture.page_id, 50).expect("list");
    // One keeper for the 30-day-old day plus the newer 20-day-old day.
    assert_eq!(
        listed.len(),
        2,
        "hourly autosaves older than a week are pruned"
    );
}

#[test]
fn version_count_is_capped_and_autosaves_go_first() {
    let fixture = Fixture::new();
    let versions = fixture.versions();

    versions
        .create(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-0000000000ff"),
            "",
            "manual",
        )
        .expect("manual");

    for index in 0..240 {
        let id = format!("0193a5c2-0000-7000-8000-{:012x}", index);
        versions
            .create_at(
                &fixture.page_id,
                &doc(&id),
                "",
                "autosave",
                &format!("2026-12-04T{:02}:{:02}:00Z", index % 24, index % 60),
            )
            .expect("autosave");
    }

    let listed = versions.list(&fixture.page_id, 500).expect("list");
    assert!(listed.len() <= 200, "cap exceeded: {}", listed.len());
    assert!(
        listed.iter().any(|summary| summary.source == "manual"),
        "explicit snapshots survive volume pruning"
    );
}

#[test]
fn diff_counts_added_and_removed_blocks() {
    let fixture = Fixture::new();
    let page = fixture.library.pages().get(&fixture.page_id).expect("page");

    let version = fixture
        .versions()
        .create(
            &fixture.page_id,
            &doc("0193a5c2-0000-7000-8000-000000000001"),
            "",
            "manual",
        )
        .expect("version");

    fixture
        .library
        .pages()
        .save(
            &page.id,
            page.rev,
            "{\"type\":\"doc\",\"content\":[\
             {\"type\":\"paragraph\",\"attrs\":{\"blockId\":\"0193a5c2-0000-7000-8000-000000000002\"}},\
             {\"type\":\"paragraph\",\"attrs\":{\"blockId\":\"0193a5c2-0000-7000-8000-000000000003\"}}]}",
            "",
        )
        .expect("save");

    let diff = fixture
        .versions()
        .diff_with_current(&fixture.page_id, &version.id)
        .expect("diff");
    assert_eq!(diff.added, 2);
    assert_eq!(diff.removed, 1);
}

#[test]
fn importing_a_page_records_an_import_version() {
    let fixture = Fixture::new();
    let (page, _kept) = fixture
        .library
        .pages()
        .import(
            Some("0193a5c2-0000-7000-8000-0000000000ee"),
            None,
            "Imported",
            "{\"type\":\"doc\",\"content\":[]}",
            "imported body",
        )
        .expect("import");

    let versions = fixture.versions().list(&page.id, 10).expect("list");
    assert_eq!(versions.len(), 1);
    assert_eq!(versions[0].source, "import");
    assert_eq!(
        fixture
            .versions()
            .get(&versions[0].id)
            .expect("version")
            .markdown_cache,
        "imported body"
    );
}
