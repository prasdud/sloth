pub mod annotations;
pub mod cuts;
pub mod fractional;
pub mod pages;
pub mod settings;
pub mod versions;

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
///
/// If the database fails its integrity check the library opens read-only
/// instead of refusing to start, so the user can still read and export. Writes
/// then fail with `AppError::ReadOnly`.
#[derive(Debug)]
pub struct Library {
    paths: LibraryPaths,
    db: Database,
    degraded: Option<String>,
}

impl Library {
    pub fn open(dir: impl Into<PathBuf>) -> Result<Self> {
        let paths = LibraryPaths::new(dir);

        fs::create_dir_all(paths.backups()).map_err(|error| AppError::LibraryIo {
            path: paths.dir().display().to_string(),
            detail: error.to_string(),
        })?;

        let database_path = paths.database();
        let db = Database::open(&database_path)?;

        let (db, degraded) = match db.integrity_check() {
            Ok(()) => (db, None),
            Err(error) => {
                drop(db);
                let read_only = Database::open_read_only(&database_path)?;
                (
                    read_only,
                    Some(format!(
                        "Recovery mode: the database failed its integrity check ({}). \
                         Your pages are read-only until this is resolved.",
                        error
                    )),
                )
            }
        };

        // Retention runs at launch as well as after each snapshot. A failure
        // here must not stop the app from opening.
        let _ = versions::VersionRepository::new(&db).prune_all();

        Ok(Self {
            paths,
            db,
            degraded,
        })
    }

    pub fn paths(&self) -> &LibraryPaths {
        &self.paths
    }

    pub fn db(&self) -> &Database {
        &self.db
    }

    pub fn is_read_only(&self) -> bool {
        self.db.is_read_only()
    }

    pub fn pages(&self) -> pages::PageRepository<'_> {
        pages::PageRepository::new(&self.db)
    }

    pub fn settings(&self) -> settings::SettingsRepository<'_> {
        settings::SettingsRepository::new(&self.db)
    }

    pub fn versions(&self) -> versions::VersionRepository<'_> {
        versions::VersionRepository::new(&self.db)
    }

    pub fn annotations(&self) -> annotations::AnnotationRepository<'_> {
        annotations::AnnotationRepository::new(&self.db)
    }

    pub fn cuts(&self) -> cuts::CutRepository<'_> {
        cuts::CutRepository::new(&self.db)
    }

    pub fn health(&self) -> Result<LibraryHealth> {
        Ok(LibraryHealth {
            ok: !self.db.is_read_only(),
            library_path: self.paths.dir().display().to_string(),
            database_path: self.paths.database().display().to_string(),
            schema_version: self.db.schema_version()?,
            journal_mode: self.db.journal_mode()?,
            read_only: self.db.is_read_only(),
            message: self.degraded.clone(),
        })
    }
}
