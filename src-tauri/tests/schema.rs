use rusqlite::Connection;
use sloth_note_lib::db::Database;
use sloth_note_lib::error::AppError;

fn table_names(conn: &Connection) -> Vec<String> {
    let mut statement = conn
        .prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view') ORDER BY name")
        .expect("prepare");
    let rows = statement
        .query_map([], |row| row.get::<_, String>(0))
        .expect("query");
    rows.map(|row| row.expect("row")).collect()
}

#[test]
fn fresh_library_applies_the_v1_schema() {
    let dir = tempfile::tempdir().expect("temp dir");
    let path = dir.path().join("sloth-note.db");

    let database = Database::open(&path).expect("open database");

    assert!(path.exists(), "database file should exist on disk");
    assert_eq!(database.schema_version().expect("schema version"), 2);
    assert_eq!(
        database.journal_mode().expect("journal mode"),
        "wal",
        "WAL is the durability/throughput baseline for autosave"
    );
    assert!(
        database.foreign_keys_enabled().expect("foreign keys"),
        "foreign keys must be enforced on every connection"
    );

    let conn = Connection::open(&path).expect("reopen");
    let tables = table_names(&conn);
    for expected in [
        "annotations",
        "cut_blocks",
        "page_versions",
        "pages",
        "pages_fts",
        "schema_migrations",
        "settings",
    ] {
        assert!(
            tables.iter().any(|name| name == expected),
            "missing table {expected}; found {tables:?}"
        );
    }

    let applied: i64 = conn
        .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
            row.get(0)
        })
        .expect("count migrations");
    assert_eq!(applied, 2, "001_initial and 002_version_markdown");

    let applied_at: String = conn
        .query_row("SELECT applied_at FROM schema_migrations", [], |row| {
            row.get(0)
        })
        .expect("applied_at");
    assert!(
        applied_at.ends_with('Z') && applied_at.len() == 20,
        "timestamps are ISO-8601 UTC: {applied_at}"
    );
}

#[test]
fn migrations_are_idempotent_across_reopens() {
    let dir = tempfile::tempdir().expect("temp dir");
    let path = dir.path().join("sloth-note.db");

    let first = Database::open(&path).expect("first open");
    assert_eq!(first.schema_version().expect("version"), 2);
    drop(first);

    let second = Database::open(&path).expect("second open");
    assert_eq!(second.schema_version().expect("version"), 2);

    let conn = Connection::open(&path).expect("reopen");
    let applied: i64 = conn
        .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
            row.get(0)
        })
        .expect("count");
    assert_eq!(applied, 2, "reopening must not re-run migrations");
}

#[test]
fn refuses_databases_newer_than_the_supported_schema() {
    let dir = tempfile::tempdir().expect("temp dir");
    let path = dir.path().join("sloth-note.db");
    drop(Database::open(&path).expect("open"));

    let conn = Connection::open(&path).expect("reopen");
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at)
         VALUES (999, '2026-12-04T00:00:00Z')",
        [],
    )
    .expect("record newer schema");
    drop(conn);

    let error = Database::open(&path).expect_err("newer schema must be refused");
    assert!(
        matches!(
            error,
            AppError::SchemaTooNew {
                found: 999,
                supported: 2
            }
        ),
        "unexpected error: {error:?}"
    );
    let message = error.to_string();
    assert!(
        message.contains("999"),
        "error names the found version: {message}"
    );
    assert!(
        message.contains("newer"),
        "error explains the mismatch: {message}"
    );
}

#[test]
fn in_memory_databases_are_usable_for_tests() {
    let database = Database::open_in_memory().expect("in-memory database");
    assert_eq!(database.schema_version().expect("version"), 2);
}

#[test]
fn page_versions_rejects_unknown_sources() {
    let dir = tempfile::tempdir().expect("temp dir");
    let path = dir.path().join("sloth-note.db");
    Database::open(&path).expect("open");

    let conn = Connection::open(&path).expect("reopen");
    conn.execute(
        "INSERT INTO pages (id, parent_id, position, title, doc_json, created_at, updated_at)
         VALUES ('p1', NULL, 'a0', 'Draft', '{}', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z')",
        [],
    )
    .expect("insert page");

    conn.execute(
        "INSERT INTO page_versions (id, page_id, doc_json, source, created_at, size_bytes)
         VALUES ('v1', 'p1', '{}', 'manual', '2026-12-04T00:00:00Z', 2)",
        [],
    )
    .expect("valid source is accepted");

    let rejected = conn.execute(
        "INSERT INTO page_versions (id, page_id, doc_json, source, created_at, size_bytes)
         VALUES ('v2', 'p1', '{}', 'made_up', '2026-12-04T00:00:00Z', 2)",
        [],
    );
    assert!(
        rejected.is_err(),
        "unknown version sources must be rejected"
    );
}

#[test]
fn deleting_a_page_cascades_to_versions_and_annotations() {
    let dir = tempfile::tempdir().expect("temp dir");
    let path = dir.path().join("sloth-note.db");
    Database::open(&path).expect("open");

    let conn = Connection::open(&path).expect("reopen");
    conn.execute_batch("PRAGMA foreign_keys = ON;")
        .expect("pragma");
    conn.execute(
        "INSERT INTO pages (id, parent_id, position, title, doc_json, created_at, updated_at)
         VALUES ('p1', NULL, 'a0', 'Draft', '{}', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z')",
        [],
    )
    .expect("insert page");
    conn.execute(
        "INSERT INTO page_versions (id, page_id, doc_json, source, created_at, size_bytes)
         VALUES ('v1', 'p1', '{}', 'manual', '2026-12-04T00:00:00Z', 2)",
        [],
    )
    .expect("insert version");
    conn.execute(
        "INSERT INTO annotations (id, page_id, block_id, kind, role, reason, status, created_at, updated_at)
         VALUES ('a1', 'p1', 'b1', 'comment', 'weak_claim', 'Unsupported.', 'open', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z')",
        [],
    )
    .expect("insert annotation");

    conn.execute("DELETE FROM pages WHERE id = 'p1'", [])
        .expect("purge page");

    for (table, condition) in [
        ("page_versions", "page_id = 'p1'"),
        ("annotations", "page_id = 'p1'"),
    ] {
        let remaining: i64 = conn
            .query_row(
                &format!("SELECT COUNT(*) FROM {table} WHERE {condition}"),
                [],
                |row| row.get(0),
            )
            .expect("count");
        assert_eq!(remaining, 0, "{table} rows should cascade with the page");
    }
}

#[test]
fn tree_and_lookup_indexes_exist() {
    let dir = tempfile::tempdir().expect("temp dir");
    let path = dir.path().join("sloth-note.db");
    Database::open(&path).expect("open");

    let conn = Connection::open(&path).expect("reopen");
    let mut statement = conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
        .expect("prepare");
    let indexes: Vec<String> = statement
        .query_map([], |row| row.get(0))
        .expect("query")
        .map(|row| row.expect("row"))
        .collect();

    for expected in [
        "pages_parent_position",
        "pages_updated",
        "page_versions_page_created",
        "annotations_page_status",
        "cut_blocks_page",
    ] {
        assert!(
            indexes.iter().any(|name| name == expected),
            "missing index {expected}; found {indexes:?}"
        );
    }
}
