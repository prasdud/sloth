use tauri::State;

use crate::error::Result;
use crate::ipc::{AnchorUpdateDto, AnnotationDto, NewCommentDto, NewFlagDto};
use crate::state::AppState;

#[tauri::command]
pub fn annotations_list(state: State<'_, AppState>, page_id: String) -> Result<Vec<AnnotationDto>> {
    let library = state.library()?;
    let annotations = library.annotations().list(&page_id)?;
    Ok(annotations.into_iter().map(AnnotationDto::from).collect())
}

/// Persists a completed review pass, replacing the open comments.
#[tauri::command]
pub fn annotations_replace(
    state: State<'_, AppState>,
    page_id: String,
    comments: Vec<NewCommentDto>,
) -> Result<Vec<AnnotationDto>> {
    let library = state.library()?;
    let comments: Vec<_> = comments.into_iter().map(Into::into).collect();
    let saved = library
        .annotations()
        .replace_comments(&page_id, &comments)?;
    Ok(saved.into_iter().map(AnnotationDto::from).collect())
}

/// Persists moved comment anchors after a Refactor split or reorder.
#[tauri::command]
pub fn annotations_reanchor(
    state: State<'_, AppState>,
    page_id: String,
    updates: Vec<AnchorUpdateDto>,
) -> Result<Vec<AnnotationDto>> {
    let library = state.library()?;
    let updates: Vec<_> = updates.into_iter().map(Into::into).collect();
    let saved = library.annotations().update_anchors(&page_id, &updates)?;
    Ok(saved.into_iter().map(AnnotationDto::from).collect())
}

#[tauri::command]
pub fn annotation_set_status(
    state: State<'_, AppState>,
    id: String,
    status: String,
) -> Result<AnnotationDto> {
    let library = state.library()?;
    Ok(library.annotations().set_status(&id, &status)?.into())
}

/// Persists a refactor plan's flags, replacing the previous open flags.
#[tauri::command]
pub fn flags_replace(
    state: State<'_, AppState>,
    page_id: String,
    flags: Vec<NewFlagDto>,
) -> Result<Vec<AnnotationDto>> {
    let library = state.library()?;
    let flags: Vec<_> = flags.into_iter().map(Into::into).collect();
    let saved = library.annotations().replace_flags(&page_id, &flags)?;
    Ok(saved.into_iter().map(AnnotationDto::from).collect())
}
