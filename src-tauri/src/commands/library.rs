use tauri::State;

use crate::error::{AppError, Result};
use crate::export::{export_library, export_page, ExportSummary};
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

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryInspection {
    pub path: String,
    pub exists: bool,
    pub is_directory: bool,
    pub has_database: bool,
    pub is_empty: bool,
}

/// Lets the first-run screen warn before initialising a library inside a folder
/// that already holds files. Never modifies anything.
#[tauri::command]
pub fn library_inspect(path: String) -> LibraryInspection {
    let dir = std::path::Path::new(path.trim());
    let exists = dir.exists();
    let is_directory = dir.is_dir();
    let has_database = is_directory && dir.join(crate::db::DATABASE_FILE).is_file();
    let is_empty = if is_directory {
        std::fs::read_dir(dir)
            .map(|mut entries| entries.next().is_none())
            .unwrap_or(false)
    } else {
        false
    };

    LibraryInspection {
        path: dir.display().to_string(),
        exists,
        is_directory,
        has_database,
        is_empty,
    }
}

/// Reads the Markdown files the user picked (folders are expanded). Parsing
/// them into documents happens in the frontend, one page per transaction.
#[tauri::command]
pub fn read_import_files(paths: Vec<String>) -> Vec<crate::import_files::TextFile> {
    crate::import_files::collect_markdown_files(&paths)
}

#[tauri::command]
pub fn library_export(
    state: State<'_, AppState>,
    destination: String,
    page_id: Option<String>,
) -> Result<ExportSummary> {
    let library = state.library()?;
    let destination = std::path::Path::new(destination.trim());

    match page_id.as_deref() {
        Some(id) => export_page(&library, destination, id),
        None => export_library(&library, destination),
    }
}
