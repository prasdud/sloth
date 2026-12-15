use rusqlite::Connection;

use crate::error::{AppError, Result};

/// Append-only migration list. Never edit a shipped migration: add a new one.
pub struct Migration {
    pub version: i64,
    pub sql: &'static str,
}

pub const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        sql: include_str!("../../migrations/001_initial.sql"),
    },
    Migration {
        version: 2,
        sql: include_str!("../../migrations/002_version_markdown.sql"),
    },
];

/// Applies every migration newer than the recorded version, each inside its own
/// transaction, and returns the resulting schema version.
pub fn apply(conn: &mut Connection) -> Result<i64> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version    INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL
        );",
    )?;

    let supported = MIGRATIONS.iter().map(|m| m.version).max().unwrap_or(0);
    let found = current_version(conn)?;
    if found > supported {
        return Err(AppError::SchemaTooNew { found, supported });
    }

    for migration in MIGRATIONS {
        if is_applied(conn, migration.version)? {
            continue;
        }

        let tx = conn
            .transaction()
            .map_err(|error| migration_error(migration, error))?;
        tx.execute_batch(migration.sql)
            .map_err(|error| migration_error(migration, error))?;
        tx.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            rusqlite::params![migration.version, now_iso8601()],
        )
        .map_err(|error| migration_error(migration, error))?;
        tx.commit()
            .map_err(|error| migration_error(migration, error))?;
    }

    current_version(conn)
}

pub fn current_version(conn: &Connection) -> Result<i64> {
    conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )
    .map_err(AppError::from)
}

fn is_applied(conn: &Connection, version: i64) -> Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = ?1)",
        [version],
        |row| row.get(0),
    )
    .map_err(AppError::from)
}

fn migration_error(migration: &Migration, error: rusqlite::Error) -> AppError {
    AppError::Migration {
        version: migration.version,
        detail: error.to_string(),
    }
}

/// ISO-8601 UTC, second precision, always with a `Z` suffix.
pub fn now_iso8601() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}
