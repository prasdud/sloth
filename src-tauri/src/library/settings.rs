use rusqlite::{params, Connection};

use crate::db::Database;
use crate::error::Result;

/// Small key/value store inside the library database: prompt overrides, UI
/// state such as expanded tree nodes, and provider preferences that are not
/// secret. API keys never go here — they live in the Keychain.
pub struct SettingsRepository<'a> {
    db: &'a Database,
}

impl<'a> SettingsRepository<'a> {
    pub fn new(db: &'a Database) -> Self {
        Self { db }
    }

    pub fn get(&self, key: &str) -> Result<Option<String>> {
        self.db.with_conn(|conn| get(conn, key))
    }

    pub fn set(&self, key: &str, value: &str) -> Result<()> {
        self.db.with_write(|conn| {
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )?;
            Ok(())
        })
    }

    pub fn delete(&self, key: &str) -> Result<()> {
        self.db.with_write(|conn| {
            conn.execute("DELETE FROM settings WHERE key = ?1", params![key])?;
            Ok(())
        })
    }

    pub fn all(&self) -> Result<Vec<(String, String)>> {
        self.db.with_conn(|conn| {
            let mut statement = conn.prepare("SELECT key, value FROM settings ORDER BY key")?;
            let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
            rows.map(|row| row.map_err(Into::into)).collect()
        })
    }
}

fn get(conn: &Connection, key: &str) -> Result<Option<String>> {
    use rusqlite::OptionalExtension;

    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |row| row.get(0),
    )
    .optional()
    .map_err(Into::into)
}
