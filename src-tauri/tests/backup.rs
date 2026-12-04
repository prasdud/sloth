use std::path::Path;

use sloth_note_lib::backup;
use sloth_note_lib::library::Library;

#[test]
fn creates_one_database_and_one_export_per_day() {
    let dir = tempfile::tempdir().expect("temp dir");
    let library = Library::open(dir.path()).expect("library");
    library.pages().create(None, "Draft").expect("page");

    let first = backup::create_daily(&library).expect("first backup");
    let second = backup::create_daily(&library).expect("second backup");

    let databases: Vec<_> = second
        .iter()
        .filter(|file| file.kind == "database")
        .collect();
    let exports: Vec<_> = second.iter().filter(|file| file.kind == "export").collect();

    assert_eq!(databases.len(), 1, "one database per day");
    assert_eq!(exports.len(), 1, "one export archive per day");
    assert_eq!(first.len(), second.len());
    assert!(databases[0].size_bytes > 0);
    assert!(Path::new(&exports[0].path).is_file());
    assert!(backup::ensure_daily(&library).expect("ensure").is_none());
}

#[test]
fn keeps_seven_daily_backups_and_prunes_the_rest() {
    let dir = tempfile::tempdir().expect("temp dir");
    let library = Library::open(dir.path()).expect("library");
    let backups = library.paths().backups();
    std::fs::create_dir_all(&backups).expect("mkdir");

    for day in 1..=20 {
        let name = format!("sloth-note-2026-11-{day:02}.db");
        std::fs::write(backups.join(name), b"x").expect("write");
    }

    let removed = backup::prune(&library).expect("prune");
    assert!(removed >= 9, "expected at least 9 removed, got {removed}");

    let remaining = backup::list(&library).expect("list");
    let databases: Vec<_> = remaining
        .iter()
        .filter(|file| file.kind == "database")
        .collect();

    assert!(
        databases.len() <= 11,
        "7 daily + up to 4 weekly, got {}",
        databases.len()
    );
    assert!(
        databases
            .iter()
            .any(|file| file.name.contains("2026-11-20")),
        "the newest backup survives"
    );
    assert!(
        !databases
            .iter()
            .any(|file| file.name.contains("2026-11-12")),
        "a mid-week backup outside the daily window is pruned"
    );
}

#[test]
fn restores_a_backup_and_keeps_a_safety_copy() {
    let dir = tempfile::tempdir().expect("temp dir");
    {
        let library = Library::open(dir.path()).expect("library");
        library.pages().create(None, "Keep me").expect("page");
        backup::create_daily(&library).expect("backup");
    }

    let library = Library::open(dir.path()).expect("reopen");
    let backup_path = backup::latest(&library)
        .expect("latest")
        .expect("a database backup")
        .path;
    drop(library);

    {
        let conn = rusqlite::Connection::open(dir.path().join("sloth-note.db")).expect("raw");
        conn.execute("DELETE FROM pages", []).expect("delete");
    }

    let safety = backup::restore(dir.path(), Path::new(&backup_path)).expect("restore");
    assert!(safety.is_file(), "the pre-restore copy must exist");

    let restored = Library::open(dir.path()).expect("reopen after restore");
    let titles: Vec<String> = restored
        .pages()
        .children(None)
        .expect("pages")
        .into_iter()
        .map(|page| page.title)
        .collect();
    assert_eq!(titles, vec!["Keep me"]);
}

#[test]
fn latest_is_none_without_backups() {
    let dir = tempfile::tempdir().expect("temp dir");
    let library = Library::open(dir.path()).expect("library");
    assert!(backup::latest(&library).expect("latest").is_none());
}
