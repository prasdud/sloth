use tauri::State;

use crate::error::Result;
use crate::ipc::{BlockDiffDto, PageDto, VersionDto, VersionSummaryDto};
use crate::state::AppState;

#[tauri::command]
pub fn versions_list(
    state: State<'_, AppState>,
    page_id: String,
    limit: Option<u32>,
) -> Result<Vec<VersionSummaryDto>> {
    let library = state.library()?;
    let versions = library
        .versions()
        .list(&page_id, limit.unwrap_or(100) as usize)?;
    Ok(versions.into_iter().map(VersionSummaryDto::from).collect())
}

#[tauri::command]
pub fn version_get(state: State<'_, AppState>, id: String) -> Result<VersionDto> {
    let library = state.library()?;
    Ok(library.versions().get(&id)?.into())
}

/// "Save version" from the UI.
#[tauri::command]
pub fn version_create(state: State<'_, AppState>, page_id: String) -> Result<VersionSummaryDto> {
    let library = state.library()?;
    let page = library.pages().get(&page_id)?;
    let version =
        library
            .versions()
            .create(&page.id, &page.doc_json, &page.markdown_cache, "manual")?;

    Ok(VersionSummaryDto {
        id: version.id,
        source: version.source,
        created_at: version.created_at,
        size_bytes: version.size_bytes,
    })
}

#[tauri::command]
pub fn version_restore(state: State<'_, AppState>, id: String) -> Result<PageDto> {
    let library = state.library()?;
    Ok(library.versions().restore(&id)?.into())
}

#[tauri::command]
pub fn version_diff(
    state: State<'_, AppState>,
    page_id: String,
    version_id: String,
) -> Result<BlockDiffDto> {
    let library = state.library()?;
    Ok(library
        .versions()
        .diff_with_current(&page_id, &version_id)?
        .into())
}
