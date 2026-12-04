use sloth_note_lib::library::Library;

#[test]
fn opening_a_library_creates_the_default_layout() {
    let dir = tempfile::tempdir().expect("temp dir");
    let library_dir = dir.path().join("Sloth Note");

    let library = Library::open(&library_dir).expect("open library");

    assert!(library_dir.is_dir(), "library directory is created");
    assert!(
        library_dir.join("backups").is_dir(),
        "backups/ is created with the library"
    );
    assert!(
        library_dir.join("sloth-note.db").is_file(),
        "sloth-note.db is created with the library"
    );
    assert_eq!(library.paths().dir(), library_dir);
}

#[test]
fn health_reports_a_ready_library() {
    let dir = tempfile::tempdir().expect("temp dir");
    let library_dir = dir.path().join("library");
    let library = Library::open(&library_dir).expect("open library");

    let health = library.health().expect("health");

    assert!(health.ok);
    assert_eq!(health.schema_version, 1);
    assert_eq!(health.journal_mode, "wal");
    assert!(health.message.is_none());
    assert_eq!(health.library_path, library_dir.display().to_string());
    assert!(health.database_path.ends_with("sloth-note.db"));
}

#[test]
fn reopening_an_existing_library_keeps_its_schema_version() {
    let dir = tempfile::tempdir().expect("temp dir");
    let library_dir = dir.path().join("library");

    drop(Library::open(&library_dir).expect("first open"));
    let library = Library::open(&library_dir).expect("second open");

    assert_eq!(library.health().expect("health").schema_version, 1);
}
