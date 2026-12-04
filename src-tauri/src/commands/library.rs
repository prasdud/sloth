use tauri::State;

use crate::error::{AppError, Result};
use crate::export::{export_library, ExportSummary};
use crate::ipc::{LibraryHealth, LibraryStateDto};
use crate::library::Library;
use crate::state::AppState;

/// Opens (creating if needed) the active library and reports its schema state.
#[tauri::command]
pub fn library_health(state: State<'_, AppState>) -> Result<LibraryHealth> {
    state.library()?.health()
}

/// The shell calls this once at startup: either a library is open, or the UI
/// shows first-run onboarding.
#[tauri::command]
pub fn library_state(state: State<'_, AppState>) -> LibraryStateDto {
    let active = state.active_library_path();
    let default_dir = state
        .default_dir()
        .ok()
        .map(|dir| dir.display().to_string());
    let recent = state.recent_libraries();

    let (health, error) = match state.library() {
        Ok(library) => (library.health().ok(), None),
        Err(error) => (None, Some(error.to_string())),
    };

    LibraryStateDto {
        active,
        default_dir,
        recent,
        health,
        error,
    }
}

/// Opens a library folder and remembers it as the most recent one.
#[tauri::command]
pub fn library_open(
    state: State<'_, AppState>,
    path: String,
    create: Option<bool>,
) -> Result<LibraryHealth> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("choose a library folder".into()));
    }

    let dir = std::path::PathBuf::from(trimmed);
    if !dir.exists() {
        if create.unwrap_or(false) {
            std::fs::create_dir_all(&dir).map_err(|error| AppError::LibraryIo {
                path: dir.display().to_string(),
                detail: error.to_string(),
            })?;
        } else {
            return Err(AppError::InvalidInput(
                "that folder does not exist yet; create it first".into(),
            ));
        }
    }

    let library: std::sync::Arc<Library> = state.open_library(dir)?;
    library.health()
}

#[tauri::command]
pub fn library_export(state: State<'_, AppState>, destination: String) -> Result<ExportSummary> {
    let library = state.library()?;
    export_library(&library, std::path::Path::new(destination.trim()))
}
