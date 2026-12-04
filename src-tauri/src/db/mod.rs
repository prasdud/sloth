pub mod migrations;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use rusqlite::{Connection, OpenFlags, Transaction};

use crate::error::{AppError, Result};

pub const DATABASE_FILE: &str = "sloth-note.db";

/// The single writer connection. Rust owns the database; the frontend only ever
/// sees typed command results.
#[derive(Debug)]
pub struct Database {
    conn: Mutex<Connection>,
    path: PathBuf,
    read_only: bool,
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
            read_only: false,
        };
        database.migrate()?;
        Ok(database)
    }

    /// Opens an existing database without the ability to write. Used for
    /// recovery when the integrity check fails or the file is on read-only
    /// media: the app must still be able to show the user their pages.
    pub fn open_read_only(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref().to_path_buf();
        let conn = Connection::open_with_flags(
            &path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        conn.busy_timeout(Duration::from_secs(5))?;
        Ok(Self {
            conn: Mutex::new(conn),
            path,
            read_only: true,
        })
    }

    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        prepare(&conn)?;
        let database = Self {
            conn: Mutex::new(conn),
            path: PathBuf::from(":memory:"),
            read_only: false,
        };
        database.migrate()?;
        Ok(database)
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn is_read_only(&self) -> bool {
        self.read_only
    }

    pub fn migrate(&self) -> Result<i64> {
        if self.read_only {
            return migrations::current_version(&self.lock());
        }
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

    /// `PRAGMA quick_check` — cheaper than `integrity_check` and enough to catch
    /// a truncated or corrupt file at launch.
    pub fn integrity_check(&self) -> Result<()> {
        let conn = self.lock();
        let verdict: String = conn.query_row("PRAGMA quick_check", [], |row| row.get(0))?;
        if verdict == "ok" {
            Ok(())
        } else {
            Err(AppError::Database(format!(
                "integrity check failed: {verdict}"
            )))
        }
    }

    /// SQLite's online backup API: safe while the app is writing.
    pub fn backup_to(&self, destination: &Path) -> Result<()> {
        let conn = self.lock();
        conn.backup("main", destination, None)
            .map_err(|error| AppError::Database(error.to_string()))
    }

    pub fn with_conn<T>(&self, action: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
        let conn = self.lock();
        action(&conn)
    }

    pub fn with_write<T>(&self, action: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
        if self.read_only {
            return Err(AppError::ReadOnly(
                "recovery mode: the database is not writable".into(),
            ));
        }
        let conn = self.lock();
        action(&conn)
    }

    pub fn with_transaction<T>(
        &self,
        action: impl FnOnce(&Transaction<'_>) -> Result<T>,
    ) -> Result<T> {
        if self.read_only {
            return Err(AppError::ReadOnly(
                "recovery mode: the database is not writable".into(),
            ));
        }
        let mut conn = self.lock();
        let transaction = conn.transaction()?;
        let value = action(&transaction)?;
        transaction.commit()?;
        Ok(value)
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
