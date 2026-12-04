pub mod migrations;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use rusqlite::Connection;

use crate::error::{AppError, Result};

pub const DATABASE_FILE: &str = "sloth-note.db";

/// The single writer connection. Rust owns the database; the frontend only ever
/// sees typed command results.
#[derive(Debug)]
pub struct Database {
    conn: Mutex<Connection>,
    path: PathBuf,
}

impl Database {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref().to_path_buf();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| AppError::LibraryIo {
                path: parent.display().to_string(),
                detail: error.to_string(),
            })?;
        }

        let conn = Connection::open(&path)?;
        prepare(&conn)?;
        let database = Self {
            conn: Mutex::new(conn),
            path,
        };
        database.migrate()?;
        Ok(database)
    }

    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        prepare(&conn)?;
        let database = Self {
            conn: Mutex::new(conn),
            path: PathBuf::from(":memory:"),
        };
        database.migrate()?;
        Ok(database)
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn migrate(&self) -> Result<i64> {
        let mut conn = self.lock();
        migrations::apply(&mut conn)
    }

    pub fn schema_version(&self) -> Result<i64> {
        let conn = self.lock();
        migrations::current_version(&conn)
    }

    pub fn journal_mode(&self) -> Result<String> {
        let conn = self.lock();
        conn.query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .map_err(AppError::from)
    }

    pub fn foreign_keys_enabled(&self) -> Result<bool> {
        let conn = self.lock();
        conn.query_row("PRAGMA foreign_keys", [], |row| row.get::<_, i64>(0))
            .map(|value| value == 1)
            .map_err(AppError::from)
    }

    fn lock(&self) -> MutexGuard<'_, Connection> {
        // A poisoned mutex means a previous caller panicked; the connection
        // itself is still valid, and refusing to serve reads would be worse.
        self.conn
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn prepare(conn: &Connection) -> Result<()> {
    conn.busy_timeout(Duration::from_secs(5))?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    // journal_mode returns the resulting mode, so it cannot use pragma_update.
    let _: String = conn.query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))?;
    Ok(())
}
