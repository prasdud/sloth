use std::sync::Arc;

use tauri::ipc::Channel;
use tauri::State;
use tokio_util::sync::CancellationToken;

use crate::ai::deepseek::{DeepSeekProvider, ACCOUNT};
use crate::ai::{
    AiError, AiEvent, ChatRequest, LlmProvider, DEFAULT_BASE_URL, DEFAULT_MODEL, DEFAULT_PROVIDER,
};
use crate::error::{AppError, Result};
use crate::ipc::{AiKeyStatus, AiSettingsDto, PromptDto, PromptsDto};
use crate::library::settings::SettingsRepository;
use crate::library::Library;
use crate::security::SecretStore;
use crate::state::AppState;

const MIN_KEY_LENGTH: usize = 8;
const PROVIDER_SETTING: &str = "ai.provider";
const BASE_URL_SETTING: &str = "ai.base_url";
const MODEL_SETTING: &str = "ai.model";

fn setting_or(settings: &SettingsRepository<'_>, key: &str, default: &str) -> Result<String> {
    Ok(settings
        .get(key)?
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| default.to_string()))
}

fn key_configured(secrets: Arc<dyn SecretStore>) -> Result<bool> {
    Ok(secrets
        .get(ACCOUNT)?
        .map(|key| !key.trim().is_empty())
        .unwrap_or(false))
}

fn settings_snapshot(library: &Library, secrets: Arc<dyn SecretStore>) -> Result<AiSettingsDto> {
    let settings = library.settings();

    Ok(AiSettingsDto {
        provider: setting_or(&settings, PROVIDER_SETTING, DEFAULT_PROVIDER)?
            .trim()
            .to_string(),
        base_url: setting_or(&settings, BASE_URL_SETTING, DEFAULT_BASE_URL)?,
        model: setting_or(&settings, MODEL_SETTING, DEFAULT_MODEL)?,
        key_configured: key_configured(secrets)?,
    })
}

fn build_provider(
    library: &Library,
    secrets: Arc<dyn SecretStore>,
) -> Result<Box<dyn LlmProvider>> {
    let settings = library.settings();
    let provider_id = setting_or(&settings, PROVIDER_SETTING, DEFAULT_PROVIDER)?;
    let base_url = setting_or(&settings, BASE_URL_SETTING, DEFAULT_BASE_URL)?;
    let model = setting_or(&settings, MODEL_SETTING, DEFAULT_MODEL)?;

    match provider_id.trim() {
        DEFAULT_PROVIDER => Ok(Box::new(DeepSeekProvider::new(secrets, base_url, model))),
        other => Err(AppError::UnknownProvider(other.to_string())),
    }
}

fn save_settings(
    library: &Library,
    secrets: Arc<dyn SecretStore>,
    base_url: &str,
    model: &str,
) -> Result<AiSettingsDto> {
    let base = base_url.trim();
    if !(base.starts_with("https://") || base.starts_with("http://localhost")) {
        return Err(AppError::InvalidInput(
            "the base URL must be https (or http://localhost for a proxy)".into(),
        ));
    }

    let model = model.trim();
    let model = if model.is_empty() {
        DEFAULT_MODEL
    } else {
        model
    };

    {
        let settings = library.settings();
        settings.set(PROVIDER_SETTING, DEFAULT_PROVIDER)?;
        settings.set(BASE_URL_SETTING, base)?;
        settings.set(MODEL_SETTING, model)?;
    }

    settings_snapshot(library, secrets)
}

fn provider(state: &AppState) -> Result<Box<dyn LlmProvider>> {
    let library = state.library()?;
    build_provider(&library, state.secrets())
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
    settings_snapshot(&library, state.secrets())
}

#[tauri::command]
pub fn ai_settings_set(
    state: State<'_, AppState>,
    base_url: String,
    model: String,
) -> Result<AiSettingsDto> {
    let library = state.library()?;
    save_settings(&library, state.secrets(), &base_url, &model)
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::security::MemorySecrets;

    fn setup() -> (tempfile::TempDir, Library, Arc<dyn SecretStore>) {
        let dir = tempfile::tempdir().expect("temp dir");
        let library = Library::open(dir.path()).expect("library");
        let secrets: Arc<dyn SecretStore> = Arc::new(MemorySecrets::new());
        (dir, library, secrets)
    }

    #[test]
    fn defaults_to_and_persists_deepseek() {
        let (_dir, library, secrets) = setup();

        let initial = settings_snapshot(&library, Arc::clone(&secrets)).expect("snapshot");
        assert_eq!(initial.provider, DEFAULT_PROVIDER);
        assert_eq!(initial.base_url, DEFAULT_BASE_URL);
        assert_eq!(initial.model, DEFAULT_MODEL);
        assert!(!initial.key_configured);

        let saved = save_settings(
            &library,
            Arc::clone(&secrets),
            "https://example.com/v1",
            " custom-model ",
        )
        .expect("save");
        assert_eq!(saved.provider, "deepseek");
        assert_eq!(saved.base_url, "https://example.com/v1");
        assert_eq!(saved.model, "custom-model");

        assert_eq!(
            library
                .settings()
                .get(PROVIDER_SETTING)
                .expect("stored provider")
                .as_deref(),
            Some("deepseek")
        );
        assert_eq!(
            build_provider(&library, secrets).expect("provider").id(),
            "deepseek"
        );
    }

    #[test]
    fn unknown_stored_provider_is_rejected() {
        let (_dir, library, secrets) = setup();
        library
            .settings()
            .set(PROVIDER_SETTING, "acme")
            .expect("store provider");

        let snapshot = settings_snapshot(&library, Arc::clone(&secrets)).expect("snapshot");
        assert_eq!(snapshot.provider, "acme");

        let error = build_provider(&library, secrets)
            .err()
            .expect("unknown provider must be rejected");
        assert!(matches!(error, AppError::UnknownProvider(ref id) if id == "acme"));
        assert_eq!(error.code(), "unknown_provider");
        assert!(error.to_string().contains("select a valid provider"));
    }
}
