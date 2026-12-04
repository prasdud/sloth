use tauri::ipc::Channel;
use tauri::State;
use tokio_util::sync::CancellationToken;

use crate::ai::deepseek::{DeepSeekProvider, ACCOUNT};
use crate::ai::{AiError, AiEvent, ChatRequest, LlmProvider, DEFAULT_BASE_URL, DEFAULT_MODEL};
use crate::error::{AppError, Result};
use crate::ipc::{AiKeyStatus, AiSettingsDto, PromptDto, PromptsDto};
use crate::library::Library;
use crate::state::AppState;

const MIN_KEY_LENGTH: usize = 8;

fn provider(state: &AppState) -> Result<DeepSeekProvider> {
    let library = state.library()?;
    let settings = library.settings();

    let base_url = settings
        .get("ai.base_url")?
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_BASE_URL.to_string());
    let model = settings
        .get("ai.model")?
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_MODEL.to_string());

    Ok(DeepSeekProvider::new(state.secrets(), base_url, model))
}

#[tauri::command]
pub fn ai_key_status(state: State<'_, AppState>) -> Result<AiKeyStatus> {
    let configured = state
        .secrets()
        .get(ACCOUNT)?
        .map(|key| !key.trim().is_empty())
        .unwrap_or(false);

    Ok(AiKeyStatus { configured })
}

/// Stores the key in the Keychain. The key is never returned, logged, or written
/// to SQLite.
#[tauri::command]
pub fn ai_set_key(state: State<'_, AppState>, key: String) -> Result<AiKeyStatus> {
    let trimmed = key.trim();
    if trimmed.len() < MIN_KEY_LENGTH {
        return Err(AppError::InvalidInput(
            "that does not look like an API key".into(),
        ));
    }

    state.secrets().set(ACCOUNT, trimmed)?;
    Ok(AiKeyStatus { configured: true })
}

#[tauri::command]
pub fn ai_delete_key(state: State<'_, AppState>) -> Result<AiKeyStatus> {
    state.secrets().delete(ACCOUNT)?;
    Ok(AiKeyStatus { configured: false })
}

#[tauri::command]
pub async fn ai_check_key(state: State<'_, AppState>) -> Result<()> {
    let provider = provider(&state)?;
    provider.check_key().await.map_err(AppError::from)
}

#[tauri::command]
pub fn ai_settings_get(state: State<'_, AppState>) -> Result<AiSettingsDto> {
    let library = state.library()?;
    let settings = library.settings();

    Ok(AiSettingsDto {
        base_url: settings
            .get("ai.base_url")?
            .unwrap_or_else(|| DEFAULT_BASE_URL.to_string()),
        model: settings
            .get("ai.model")?
            .unwrap_or_else(|| DEFAULT_MODEL.to_string()),
        key_configured: state
            .secrets()
            .get(ACCOUNT)?
            .map(|key| !key.trim().is_empty())
            .unwrap_or(false),
    })
}

#[tauri::command]
pub fn ai_settings_set(
    state: State<'_, AppState>,
    base_url: String,
    model: String,
) -> Result<AiSettingsDto> {
    let base = base_url.trim();
    if !(base.starts_with("https://") || base.starts_with("http://localhost")) {
        return Err(AppError::InvalidInput(
            "the base URL must be https (or http://localhost for a proxy)".into(),
        ));
    }

    let library = state.library()?;
    {
        let settings = library.settings();
        settings.set("ai.base_url", base)?;
        let model = model.trim();
        settings.set(
            "ai.model",
            if model.is_empty() {
                DEFAULT_MODEL
            } else {
                model
            },
        )?;
    }

    Ok(AiSettingsDto {
        base_url: base.to_string(),
        model: if model.trim().is_empty() {
            DEFAULT_MODEL.to_string()
        } else {
            model.trim().to_string()
        },
        key_configured: state
            .secrets()
            .get(ACCOUNT)?
            .map(|key| !key.trim().is_empty())
            .unwrap_or(false),
    })
}

/// Streams one model response. Every outcome reaches the frontend through the
/// channel, so the invoke result stays a plain acknowledgement.
#[tauri::command]
pub async fn ai_stream(
    state: State<'_, AppState>,
    request: ChatRequest,
    on_event: Channel<AiEvent>,
) -> Result<()> {
    let provider = provider(&state)?;
    let cancel = CancellationToken::new();
    state.set_cancel(cancel.clone());

    let outcome = provider
        .stream_chat(request, on_event.clone(), cancel)
        .await;

    state.clear_cancel();

    if let Err(error) = outcome {
        // A failure that already reached the channel is not repeated; the
        // frontend treats the first terminal event as final either way.
        if !matches!(error, AiError::Cancelled) {
            let _ = on_event.send(AiEvent::failed(&error));
        }
    }

    Ok(())
}

#[tauri::command]
pub fn ai_cancel(state: State<'_, AppState>) -> Result<()> {
    state.cancel_stream();
    Ok(())
}

fn prompts_snapshot(library: &Library) -> Result<PromptsDto> {
    let review = crate::prompts::get(library, crate::prompts::REVIEW)?;
    let refactor = crate::prompts::get(library, crate::prompts::REFACTOR)?;

    Ok(PromptsDto {
        review: PromptDto {
            text: review.text,
            is_default: review.is_default,
        },
        refactor: PromptDto {
            text: refactor.text,
            is_default: refactor.is_default,
        },
    })
}

#[tauri::command]
pub fn prompts_get(state: State<'_, AppState>) -> Result<PromptsDto> {
    let library = state.library()?;
    prompts_snapshot(&library)
}

#[tauri::command]
pub fn prompt_set(state: State<'_, AppState>, kind: String, text: String) -> Result<PromptsDto> {
    let library = state.library()?;
    crate::prompts::set(&library, &kind, &text)?;
    prompts_snapshot(&library)
}

#[tauri::command]
pub fn prompt_reset(state: State<'_, AppState>, kind: String) -> Result<PromptsDto> {
    let library = state.library()?;
    crate::prompts::reset(&library, &kind)?;
    prompts_snapshot(&library)
}
