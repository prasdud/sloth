use tauri::State;

use crate::error::Result;
use crate::ipc::CutBlockDto;
use crate::state::AppState;

#[tauri::command]
pub fn cuts_create(
    state: State<'_, AppState>,
    page_id: String,
    blocks: Vec<String>,
    source_version: Option<String>,
) -> Result<Vec<CutBlockDto>> {
    let library = state.library()?;
    let created = library
        .cuts()
        .create_many(&page_id, &blocks, source_version.as_deref())?;
    Ok(created.into_iter().map(CutBlockDto::from).collect())
}

#[tauri::command]
pub fn cuts_list(state: State<'_, AppState>, page_id: String) -> Result<Vec<CutBlockDto>> {
    let library = state.library()?;
    let cuts = library.cuts().list(&page_id)?;
    Ok(cuts.into_iter().map(CutBlockDto::from).collect())
}

/// Marks a cut as restored and returns its block so the editor can re-insert it.
#[tauri::command]
pub fn cut_restore(state: State<'_, AppState>, id: String) -> Result<CutBlockDto> {
    let library = state.library()?;
    Ok(library.cuts().restore(&id)?.into())
}

/// Writes `<page>.cuts.md` into the chosen folder and returns its path.
#[tauri::command]
pub fn cuts_export(
    state: State<'_, AppState>,
    page_id: String,
    destination: String,
) -> Result<String> {
    let library = state.library()?;
    let page = library.pages().get(&page_id)?;
    let markdown = library.cuts().markdown(&page_id, &page.title)?;

    let file_name = format!("{}.cuts.md", crate::export::sanitise(&page.title));
    let path = std::path::Path::new(destination.trim()).join(file_name);

    std::fs::write(&path, markdown).map_err(|error| crate::error::AppError::LibraryIo {
        path: path.display().to_string(),
        detail: error.to_string(),
    })?;

    Ok(path.display().to_string())
}
