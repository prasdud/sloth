use std::env;
use std::fs;
use std::path::{Path, PathBuf};

use crate::db::{Database, DATABASE_FILE};
use crate::error::{AppError, Result};
use crate::ipc::LibraryHealth;

/// Overrides the library location. Used by development, tests, and the perf
/// harness so a smoke run never writes into the user's Documents folder.
pub const LIBRARY_DIR_ENV: &str = "SLOTH_LIBRARY_DIR";
pub const DEFAULT_LIBRARY_FOLDER: &str = "Sloth Note";

#[derive(Debug, Clone)]
pub struct LibraryPaths {
    dir: PathBuf,
}

impl LibraryPaths {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn database(&self) -> PathBuf {
        self.dir.join(DATABASE_FILE)
    }

    pub fn backups(&self) -> PathBuf {
        self.dir.join("backups")
    }
}

/// `$SLOTH_LIBRARY_DIR` if set, otherwise `~/Documents/Sloth Note`.
pub fn default_library_dir() -> Result<PathBuf> {
    if let Some(dir) = env::var_os(LIBRARY_DIR_ENV).filter(|value| !value.is_empty()) {
        return Ok(PathBuf::from(dir));
    }

    let home = env::var_os("HOME")
        .filter(|value| !value.is_empty())
        .ok_or_else(|| AppError::Library("HOME is not set".to_string()))?;

    Ok(PathBuf::from(home)
        .join("Documents")
        .join(DEFAULT_LIBRARY_FOLDER))
}

/// An opened library: directory layout plus the database handle.
#[derive(Debug)]
pub struct Library {
    paths: LibraryPaths,
    db: Database,
}

impl Library {
    pub fn open(dir: impl Into<PathBuf>) -> Result<Self> {
        let paths = LibraryPaths::new(dir);

        fs::create_dir_all(paths.backups()).map_err(|error| AppError::LibraryIo {
            path: paths.dir().display().to_string(),
            detail: error.to_string(),
        })?;

        let db = Database::open(paths.database())?;
        Ok(Self { paths, db })
    }

    pub fn paths(&self) -> &LibraryPaths {
        &self.paths
    }

    pub fn db(&self) -> &Database {
        &self.db
    }

    pub fn health(&self) -> Result<LibraryHealth> {
        Ok(LibraryHealth {
            ok: true,
            library_path: self.paths.dir().display().to_string(),
            database_path: self.paths.database().display().to_string(),
            schema_version: self.db.schema_version()?,
            journal_mode: self.db.journal_mode()?,
            message: None,
        })
    }
}
