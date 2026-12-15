use serde::{Deserialize, Serialize};

use crate::library::annotations::{AnchorUpdate, Annotation, NewComment, NewFlag};
use crate::library::cuts::CutBlock;
use crate::library::pages::{Page, SaveResult, SearchHit};
use crate::library::versions::{BlockDiff, Version, VersionSummary};

/// Typed IPC payloads. Every struct here crosses the Tauri boundary and must
/// stay in sync with `src/lib/ipc.ts`. Fields are camelCase on the wire.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub tauri_version: String,
    pub platform: String,
    pub arch: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LibraryHealth {
    pub ok: bool,
    pub library_path: String,
    pub database_path: String,
    pub schema_version: i64,
    pub journal_mode: String,
    pub read_only: bool,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PageDto {
    pub id: String,
    pub parent_id: Option<String>,
    pub position: String,
    pub title: String,
    pub doc_json: String,
    pub markdown_cache: String,
    pub created_at: String,
    pub updated_at: String,
    pub rev: i64,
    pub deleted_at: Option<String>,
}

impl From<Page> for PageDto {
    fn from(page: Page) -> Self {
        Self {
            id: page.id,
            parent_id: page.parent_id,
            position: page.position,
            title: page.title,
            doc_json: page.doc_json,
            markdown_cache: page.markdown_cache,
            created_at: page.created_at,
            updated_at: page.updated_at,
            rev: page.rev,
            deleted_at: page.deleted_at,
        }
    }
}

/// What the sidebar needs: no document body, so listing is cheap even for a
/// large library.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PageSummary {
    pub id: String,
    pub parent_id: Option<String>,
    pub position: String,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

impl From<Page> for PageSummary {
    fn from(page: Page) -> Self {
        Self {
            id: page.id,
            parent_id: page.parent_id,
            position: page.position,
            title: page.title,
            created_at: page.created_at,
            updated_at: page.updated_at,
            deleted_at: page.deleted_at,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SaveResultDto {
    pub rev: i64,
    pub updated_at: String,
}

impl From<SaveResult> for SaveResultDto {
    fn from(result: SaveResult) -> Self {
        Self {
            rev: result.rev,
            updated_at: result.updated_at,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SearchHitDto {
    pub page_id: String,
    pub title: String,
    pub excerpt: String,
}

impl From<SearchHit> for SearchHitDto {
    fn from(hit: SearchHit) -> Self {
        Self {
            page_id: hit.page_id,
            title: hit.title,
            excerpt: hit.excerpt,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MovePageRequest {
    pub id: String,
    /// `before`, `after`, or `inside`.
    pub relation: String,
    pub target_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPageRequest {
    pub id: Option<String>,
    pub parent_id: Option<String>,
    pub title: String,
    pub doc_json: String,
    pub markdown: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportPageResult {
    pub page_id: String,
    pub title: String,
    /// True when the id from the file's frontmatter was free and kept.
    pub used_imported_id: bool,
}

/// Everything the shell needs to decide between onboarding and the editor.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryStateDto {
    pub active: Option<String>,
    pub default_dir: Option<String>,
    pub recent: Vec<String>,
    pub health: Option<LibraryHealth>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiKeyStatus {
    pub configured: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiSettingsDto {
    pub provider: String,
    pub base_url: String,
    pub model: String,
    pub key_configured: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PromptDto {
    pub text: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PromptsDto {
    pub review: PromptDto,
    pub refactor: PromptDto,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VersionSummaryDto {
    pub id: String,
    pub source: String,
    pub created_at: String,
    pub size_bytes: i64,
}

impl From<VersionSummary> for VersionSummaryDto {
    fn from(summary: VersionSummary) -> Self {
        Self {
            id: summary.id,
            source: summary.source,
            created_at: summary.created_at,
            size_bytes: summary.size_bytes,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VersionDto {
    pub id: String,
    pub page_id: String,
    pub doc_json: String,
    pub markdown_cache: String,
    pub source: String,
    pub created_at: String,
    pub size_bytes: i64,
}

impl From<Version> for VersionDto {
    fn from(version: Version) -> Self {
        Self {
            id: version.id,
            page_id: version.page_id,
            doc_json: version.doc_json,
            markdown_cache: version.markdown_cache,
            source: version.source,
            created_at: version.created_at,
            size_bytes: version.size_bytes,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BlockDiffDto {
    pub added: i64,
    pub removed: i64,
}

impl From<BlockDiff> for BlockDiffDto {
    fn from(diff: BlockDiff) -> Self {
        Self {
            added: diff.added,
            removed: diff.removed,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AnnotationDto {
    pub id: String,
    pub page_id: String,
    pub block_id: String,
    pub kind: String,
    pub role: String,
    pub reason: String,
    pub quote: String,
    pub prefix: String,
    pub suffix: String,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

impl From<Annotation> for AnnotationDto {
    fn from(annotation: Annotation) -> Self {
        Self {
            id: annotation.id,
            page_id: annotation.page_id,
            block_id: annotation.block_id,
            kind: annotation.kind,
            role: annotation.role,
            reason: annotation.reason,
            quote: annotation.quote,
            prefix: annotation.prefix,
            suffix: annotation.suffix,
            status: annotation.status,
            created_at: annotation.created_at,
            updated_at: annotation.updated_at,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewCommentDto {
    pub block_id: String,
    pub role: String,
    pub reason: String,
    #[serde(default)]
    pub quote: String,
    #[serde(default)]
    pub prefix: String,
    #[serde(default)]
    pub suffix: String,
}

impl From<NewCommentDto> for NewComment {
    fn from(comment: NewCommentDto) -> Self {
        Self {
            block_id: comment.block_id,
            role: comment.role,
            reason: comment.reason,
            quote: comment.quote,
            prefix: comment.prefix,
            suffix: comment.suffix,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnchorUpdateDto {
    pub id: String,
    pub block_id: String,
    #[serde(default)]
    pub prefix: String,
    #[serde(default)]
    pub suffix: String,
}

impl From<AnchorUpdateDto> for AnchorUpdate {
    fn from(update: AnchorUpdateDto) -> Self {
        Self {
            id: update.id,
            block_id: update.block_id,
            prefix: update.prefix,
            suffix: update.suffix,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CutBlockDto {
    pub id: String,
    pub page_id: String,
    pub block_json: String,
    pub created_at: String,
    pub text: String,
}

impl From<CutBlock> for CutBlockDto {
    fn from(cut: CutBlock) -> Self {
        Self {
            text: crate::library::cuts::block_text(&cut.block_json),
            id: cut.id,
            page_id: cut.page_id,
            block_json: cut.block_json,
            created_at: cut.created_at,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewFlagDto {
    pub block_id: String,
    pub role: String,
    pub reason: String,
}

impl From<NewFlagDto> for NewFlag {
    fn from(flag: NewFlagDto) -> Self {
        Self {
            block_id: flag.block_id,
            role: flag.role,
            reason: flag.reason,
        }
    }
}
