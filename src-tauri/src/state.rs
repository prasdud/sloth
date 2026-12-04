use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use tokio_util::sync::CancellationToken;

use crate::config::Config;
use crate::error::{AppError, Result};
use crate::library::{default_library_dir, Library};
use crate::security::{MacKeychain, SecretStore};

/// Application state managed by Tauri. Libraries are opened on demand so a
/// library problem surfaces in the UI instead of preventing the window from
/// appearing.
pub struct AppState {
    config_dir: PathBuf,
    config: Mutex<Config>,
    library: Mutex<Option<Arc<Library>>>,
    secrets: Arc<dyn SecretStore>,
    cancel: Mutex<Option<CancellationToken>>,
}

impl AppState {
    pub fn load(config_dir: PathBuf) -> Self {
        let config = Config::load(&config_dir);
        let library = config
            .active_library
            .as_ref()
            .map(PathBuf::from)
            .and_then(|dir| Library::open(dir).ok())
            .map(Arc::new);

        Self {
            config_dir,
            config: Mutex::new(config),
            library: Mutex::new(library),
            secrets: Arc::new(MacKeychain::new()),
            cancel: Mutex::new(None),
        }
    }

    /// Test/headless constructor: an already opened library and no config.
    pub fn with_library(config_dir: PathBuf, library: Library) -> Self {
        Self {
            config_dir,
            config: Mutex::new(Config::default()),
            library: Mutex::new(Some(Arc::new(library))),
            secrets: Arc::new(MacKeychain::new()),
            cancel: Mutex::new(None),
        }
    }

    /// Replaces the Keychain with an in-memory store (tests, headless runs).
    pub fn with_secrets(mut self, secrets: Arc<dyn SecretStore>) -> Self {
        self.secrets = secrets;
        self
    }

    pub fn secrets(&self) -> Arc<dyn SecretStore> {
        Arc::clone(&self.secrets)
    }

    pub fn set_cancel(&self, token: CancellationToken) {
        *self
            .cancel
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(token);
    }

    pub fn clear_cancel(&self) {
        *self
            .cancel
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
    }

    pub fn cancel_stream(&self) {
        if let Some(token) = self
            .cancel
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .take()
        {
            token.cancel();
        }
    }

    pub fn config_dir(&self) -> &Path {
        &self.config_dir
    }

    pub fn default_dir(&self) -> Result<PathBuf> {
        default_library_dir()
    }

    pub fn active_library_path(&self) -> Option<String> {
        self.config_lock().active_library.clone()
    }

    pub fn recent_libraries(&self) -> Vec<String> {
        self.config_lock().recent_libraries.clone()
    }

    /// Opens a library, remembers it, and makes it the active one.
    pub fn open_library(&self, dir: impl Into<PathBuf>) -> Result<Arc<Library>> {
        let dir = dir.into();
        let library = Arc::new(Library::open(&dir)?);

        {
            let mut config = self.config_lock();
            config.note_library(&dir);
            config.save(&self.config_dir)?;
        }

        *self.library_lock() = Some(Arc::clone(&library));
        Ok(library)
    }

    pub fn library(&self) -> Result<Arc<Library>> {
        if let Some(library) = self.library_lock().as_ref() {
            return Ok(Arc::clone(library));
        }

        let active = self.active_library_path().ok_or_else(|| {
            AppError::Library("no library is open yet; choose a folder to start".into())
        })?;

        self.open_library(PathBuf::from(active))
    }

    /// Drops the open handle so a backup restore can replace the file.
    pub fn close_library(&self) {
        *self.library_lock() = None;
    }

    pub fn config_snapshot(&self) -> Config {
        self.config_lock().clone()
    }

    fn config_lock(&self) -> MutexGuard<'_, Config> {
        self.config
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn library_lock(&self) -> MutexGuard<'_, Option<Arc<Library>>> {
        self.library
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}
