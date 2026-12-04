use tauri::State;

use crate::error::AppError;
use crate::ipc::{
    ImportPageRequest, ImportPageResult, MovePageRequest, PageDto, PageSummary, SaveResultDto,
    SearchHitDto,
};
use crate::library::pages::{DeleteStrategy, MoveTarget};
use crate::state::AppState;

type CommandResult<T> = Result<T, AppError>;

#[tauri::command]
pub fn pages_list(state: State<'_, AppState>) -> CommandResult<Vec<PageSummary>> {
    let library = state.library()?;
    let pages = library.pages().list_live()?;
    Ok(pages.into_iter().map(PageSummary::from).collect())
}

#[tauri::command]
pub fn pages_trash(state: State<'_, AppState>) -> CommandResult<Vec<PageSummary>> {
    let library = state.library()?;
    let pages = library.pages().trash()?;
    Ok(pages.into_iter().map(PageSummary::from).collect())
}

#[tauri::command]
pub fn page_get(state: State<'_, AppState>, id: String) -> CommandResult<PageDto> {
    let library = state.library()?;
    Ok(library.pages().get(&id)?.into())
}

#[tauri::command]
pub fn page_create(
    state: State<'_, AppState>,
    parent_id: Option<String>,
    title: String,
) -> CommandResult<PageDto> {
    let library = state.library()?;
    Ok(library.pages().create(parent_id.as_deref(), &title)?.into())
}

#[tauri::command]
pub fn page_rename(
    state: State<'_, AppState>,
    id: String,
    title: String,
) -> CommandResult<PageDto> {
    let library = state.library()?;
    Ok(library.pages().rename(&id, &title)?.into())
}

#[tauri::command]
pub fn page_save(
    state: State<'_, AppState>,
    id: String,
    expected_rev: i64,
    doc_json: String,
    markdown: String,
) -> CommandResult<SaveResultDto> {
    let library = state.library()?;
    Ok(library
        .pages()
        .save(&id, expected_rev, &doc_json, &markdown)?
        .into())
}

#[tauri::command]
pub fn page_duplicate(state: State<'_, AppState>, id: String) -> CommandResult<PageDto> {
    let library = state.library()?;
    Ok(library.pages().duplicate(&id)?.into())
}

#[tauri::command]
pub fn page_move(state: State<'_, AppState>, request: MovePageRequest) -> CommandResult<PageDto> {
    let library = state.library()?;
    let target = MoveTarget::parse(&request.relation, &request.target_id)?;
    Ok(library.pages().move_page(&request.id, &target)?.into())
}

/// Deleting with children requires an explicit choice:
/// `move_children_up` or `delete_subtree`.
#[tauri::command]
pub fn page_delete(
    state: State<'_, AppState>,
    id: String,
    strategy: String,
) -> CommandResult<Vec<String>> {
    let library = state.library()?;
    let strategy = DeleteStrategy::parse(&strategy)?;
    library.pages().soft_delete(&id, strategy)
}

#[tauri::command]
pub fn page_restore(state: State<'_, AppState>, id: String) -> CommandResult<PageDto> {
    let library = state.library()?;
    Ok(library.pages().restore(&id)?.into())
}

#[tauri::command]
pub fn page_purge(state: State<'_, AppState>, id: String) -> CommandResult<()> {
    let library = state.library()?;
    library.pages().purge(&id)
}

#[tauri::command]
pub fn pages_search(
    state: State<'_, AppState>,
    query: String,
    limit: Option<u32>,
) -> CommandResult<Vec<SearchHitDto>> {
    let library = state.library()?;
    let hits = library
        .pages()
        .search(&query, limit.unwrap_or(20) as usize)?;
    Ok(hits.into_iter().map(SearchHitDto::from).collect())
}

#[tauri::command]
pub fn settings_get(state: State<'_, AppState>, key: String) -> CommandResult<Option<String>> {
    let library = state.library()?;
    library.settings().get(&key)
}

#[tauri::command]
pub fn settings_set(state: State<'_, AppState>, key: String, value: String) -> CommandResult<()> {
    let library = state.library()?;
    library.settings().set(&key, &value)
}

#[tauri::command]
pub fn page_import(
    state: State<'_, AppState>,
    request: ImportPageRequest,
) -> CommandResult<ImportPageResult> {
    let library = state.library()?;
    let (page, used_imported_id) = library.pages().import(
        request.id.as_deref(),
        request.parent_id.as_deref(),
        &request.title,
        &request.doc_json,
        &request.markdown,
    )?;

    Ok(ImportPageResult {
        page_id: page.id,
        title: page.title,
        used_imported_id,
    })
}
