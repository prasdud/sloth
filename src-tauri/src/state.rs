use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use crate::error::{AppError, Result};
use crate::library::{default_library_dir, Library};

/// Application state managed by Tauri. The library is opened lazily so a
/// library problem surfaces as a health error instead of preventing the window
/// from appearing.
#[derive(Debug)]
pub struct AppState {
    library_dir: Option<PathBuf>,
    init_error: Option<String>,
    library: Mutex<Option<Arc<Library>>>,
}

impl AppState {
    pub fn new(library_dir: PathBuf) -> Self {
        Self {
            library_dir: Some(library_dir),
            init_error: None,
            library: Mutex::new(None),
        }
    }

    pub fn from_environment() -> Self {
        match default_library_dir() {
            Ok(dir) => Self::new(dir),
            Err(error) => Self {
                library_dir: None,
                init_error: Some(error.to_string()),
                library: Mutex::new(None),
            },
        }
    }

    pub fn library_dir(&self) -> Option<&Path> {
        self.library_dir.as_deref()
    }

    pub fn init_error(&self) -> Option<&str> {
        self.init_error.as_deref()
    }

    pub fn library(&self) -> Result<Arc<Library>> {
        let dir = self
            .library_dir
            .clone()
            .ok_or_else(|| self.unresolved_error())?;

        let mut guard = self.lock();
        if let Some(library) = guard.as_ref() {
            return Ok(Arc::clone(library));
        }

        let library = Arc::new(Library::open(dir)?);
        *guard = Some(Arc::clone(&library));
        Ok(library)
    }

    fn unresolved_error(&self) -> AppError {
        AppError::Library(
            self.init_error
                .clone()
                .unwrap_or_else(|| "library directory is not configured".to_string()),
        )
    }

    fn lock(&self) -> MutexGuard<'_, Option<Arc<Library>>> {
        self.library
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}
