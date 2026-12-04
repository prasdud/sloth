use serde::Serialize;
use tauri::State;

use crate::backup::{self, BackupFile};
use crate::error::{AppError, Result};
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResult {
    pub safety_path: String,
    pub library: String,
}

#[tauri::command]
pub fn backup_now(state: State<'_, AppState>) -> Result<Vec<BackupFile>> {
    let library = state.library()?;
    backup::create_daily(&library)
}

/// Called once after the workspace mounts: makes today's backup if missing,
/// without blocking the window (the command is async from the UI's point of
/// view, and the export runs after the editor is interactive).
#[tauri::command]
pub fn backup_ensure(state: State<'_, AppState>) -> Result<Option<Vec<BackupFile>>> {
    let library = state.library()?;
    backup::ensure_daily(&library)
}

#[tauri::command]
pub fn backup_list(state: State<'_, AppState>) -> Result<Vec<BackupFile>> {
    let library = state.library()?;
    backup::list(&library)
}

#[tauri::command]
pub fn backup_latest(state: State<'_, AppState>) -> Result<Option<BackupFile>> {
    let library = state.library()?;
    backup::latest(&library)
}

#[tauri::command]
pub fn backup_restore(state: State<'_, AppState>, path: String) -> Result<RestoreResult> {
    let library = state.library()?;
    let dir = library.paths().dir().to_path_buf();

    // Close first: replacing an open SQLite file under a live connection is how
    // libraries get corrupted.
    state.close_library();

    let safety = backup::restore(&dir, std::path::Path::new(&path))?;

    state.open_library(&dir).map_err(|error| {
        AppError::Library(format!(
            "the backup was copied but the library could not be reopened: {error}"
        ))
    })?;

    Ok(RestoreResult {
        safety_path: safety.display().to_string(),
        library: dir.display().to_string(),
    })
}
