use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, Result};

pub const CONFIG_FILE: &str = "config.json";
const MAX_RECENT_LIBRARIES: usize = 8;

/// Per-user configuration that lives outside any library, because it has to
/// remember which library to open. Secrets never go here.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub active_library: Option<String>,
    pub recent_libraries: Vec<String>,
}

impl Config {
    /// Reads config, falling back to defaults when the file is missing or
    /// unparsable: a corrupt preference file must not block the app.
    pub fn load(dir: &Path) -> Self {
        let path = dir.join(CONFIG_FILE);
        let Ok(contents) = fs::read_to_string(&path) else {
            return Self::default();
        };
        serde_json::from_str(&contents).unwrap_or_default()
    }

    pub fn save(&self, dir: &Path) -> Result<()> {
        fs::create_dir_all(dir).map_err(|error| AppError::LibraryIo {
            path: dir.display().to_string(),
            detail: error.to_string(),
        })?;

        let path = dir.join(CONFIG_FILE);
        let temporary = dir.join(format!("{CONFIG_FILE}.tmp"));
        let json = serde_json::to_string_pretty(self)
            .map_err(|error| AppError::Library(error.to_string()))?;

        fs::write(&temporary, json).map_err(|error| AppError::LibraryIo {
            path: temporary.display().to_string(),
            detail: error.to_string(),
        })?;
        fs::rename(&temporary, &path).map_err(|error| AppError::LibraryIo {
            path: path.display().to_string(),
            detail: error.to_string(),
        })?;
        Ok(())
    }

    /// Records a library as active and most recent, keeping the list short and
    /// free of duplicates.
    pub fn note_library(&mut self, dir: &Path) {
        let value = dir.display().to_string();
        self.active_library = Some(value.clone());
        self.recent_libraries.retain(|recent| recent != &value);
        self.recent_libraries.insert(0, value);
        self.recent_libraries.truncate(MAX_RECENT_LIBRARIES);
    }

    pub fn path(config_dir: &Path) -> PathBuf {
        config_dir.join(CONFIG_FILE)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_config_is_not_an_error() {
        let dir = tempfile::tempdir().expect("temp dir");
        assert_eq!(Config::load(dir.path()), Config::default());
    }

    #[test]
    fn corrupt_config_falls_back_to_defaults() {
        let dir = tempfile::tempdir().expect("temp dir");
        fs::write(dir.path().join(CONFIG_FILE), "{not json").expect("write");
        assert_eq!(Config::load(dir.path()), Config::default());
    }

    #[test]
    fn round_trips_through_disk() {
        let dir = tempfile::tempdir().expect("temp dir");
        let mut config = Config::default();
        config.note_library(Path::new("/tmp/library-one"));

        config.save(dir.path()).expect("save");
        assert_eq!(Config::load(dir.path()), config);
        assert!(Config::path(dir.path()).is_file());
    }

    #[test]
    fn recent_libraries_are_deduplicated_and_capped() {
        let mut config = Config::default();
        for index in 0..12 {
            config.note_library(Path::new(&format!("/tmp/library-{index}")));
        }
        config.note_library(Path::new("/tmp/library-3"));

        assert_eq!(config.recent_libraries.len(), MAX_RECENT_LIBRARIES);
        assert_eq!(config.recent_libraries[0], "/tmp/library-3");
        assert_eq!(
            config
                .recent_libraries
                .iter()
                .filter(|entry| entry.as_str() == "/tmp/library-3")
                .count(),
            1
        );
        assert_eq!(config.active_library.as_deref(), Some("/tmp/library-3"));
    }
}
