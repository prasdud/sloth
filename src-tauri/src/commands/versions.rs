use tauri::State;

use crate::error::{AppError, Result};
use crate::ipc::{BlockDiffDto, PageDto, VersionDto, VersionSummaryDto};
use crate::library::Library;
use crate::state::AppState;

const CREATE_SOURCES: [&str; 2] = ["manual", "ai_apply"];

fn create_version(
    library: &Library,
    page_id: &str,
    source: Option<&str>,
) -> Result<VersionSummaryDto> {
    let source = source.unwrap_or("manual");
    if !CREATE_SOURCES.contains(&source) {
        return Err(AppError::InvalidInput(format!(
            "unknown version source: {source}"
        )));
    }

    let page = library.pages().get(page_id)?;
    let version =
        library
            .versions()
            .create(&page.id, &page.doc_json, &page.markdown_cache, source)?;

    Ok(VersionSummaryDto {
        id: version.id,
        source: version.source,
        created_at: version.created_at,
        size_bytes: version.size_bytes,
    })
}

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

/// "Save version" from the UI, or the pre-apply snapshot for an AI refactor.
#[tauri::command]
pub fn version_create(
    state: State<'_, AppState>,
    page_id: String,
    source: Option<String>,
) -> Result<VersionSummaryDto> {
    let library = state.library()?;
    create_version(&library, &page_id, source.as_deref())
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

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, Library, String) {
        let dir = tempfile::tempdir().expect("temp dir");
        let library = Library::open(dir.path().join("library")).expect("library");
        let page = library.pages().create(None, "Draft").expect("page");
        (dir, library, page.id)
    }

    #[test]
    fn version_create_honors_the_allow_listed_source() {
        let (_dir, library, page_id) = setup();

        let ai = create_version(&library, &page_id, Some("ai_apply")).expect("ai_apply");
        assert_eq!(ai.source, "ai_apply");

        let manual = create_version(&library, &page_id, None).expect("manual");
        assert_eq!(manual.source, "manual");
    }

    #[test]
    fn version_create_rejects_sources_outside_the_allow_list() {
        let (_dir, library, page_id) = setup();

        let error = create_version(&library, &page_id, Some("import"))
            .expect_err("internal sources cannot be created from the UI");
        assert!(matches!(error, AppError::InvalidInput(_)));
        assert!(error.to_string().contains("import"));
    }
}
