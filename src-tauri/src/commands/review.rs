use tauri::State;

use crate::error::Result;
use crate::ipc::{AnnotationDto, NewCommentDto};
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

#[tauri::command]
pub fn annotation_set_status(
    state: State<'_, AppState>,
    id: String,
    status: String,
) -> Result<AnnotationDto> {
    let library = state.library()?;
    Ok(library.annotations().set_status(&id, &status)?.into())
}
