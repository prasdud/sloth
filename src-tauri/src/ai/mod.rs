pub mod deepseek;
pub mod error;
pub mod redact;
pub mod sse;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tokio_util::sync::CancellationToken;

pub use error::AiError;

pub const DEFAULT_PROVIDER: &str = "deepseek";
pub const DEFAULT_BASE_URL: &str = "https://api.deepseek.com";
pub const DEFAULT_MODEL: &str = "deepseek-chat";
pub const TEMPERATURE: f32 = 0.3;
pub const MAX_OUTPUT_TOKENS: u32 = 4_096;
pub const REQUEST_TIMEOUT_SECS: u64 = 60;
pub const MAX_LINE_BYTES: usize = 8 * 1024;
pub const MAX_TOTAL_BYTES: usize = 4 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    /// System prompt: the mode's instructions, assembled by the frontend.
    pub system: String,
    /// The user turn: the structured page payload.
    pub payload: String,
}

impl ChatRequest {
    pub fn messages(&self) -> Vec<ChatMessage> {
        vec![
            ChatMessage {
                role: "system".to_string(),
                content: self.system.clone(),
            },
            ChatMessage {
                role: "user".to_string(),
                content: self.payload.clone(),
            },
        ]
    }
}

/// Events streamed to the frontend through a Tauri channel. The frontend treats
/// `line` values as opaque JSONL text and validates them itself.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum AiEvent {
    Started,
    Line { line: String },
    Finished,
    Failed { code: String, message: String },
    Cancelled,
}

impl AiEvent {
    pub fn failed(error: &AiError) -> Self {
        Self::Failed {
            code: error.code().to_string(),
            message: error.to_string(),
        }
    }
}

#[async_trait]
pub trait LlmProvider: Send + Sync {
    fn id(&self) -> &'static str;

    async fn stream_chat(
        &self,
        request: ChatRequest,
        channel: Channel<AiEvent>,
        cancel: CancellationToken,
    ) -> Result<(), AiError>;

    /// Cheap authenticated request used by "Check key".
    async fn check_key(&self) -> Result<(), AiError>;
}

/// Races a future against a cancellation token. Used around every network
/// await so a cancel is honoured while the request or stream is in flight.
pub async fn await_or_cancel<F: std::future::Future>(
    future: F,
    cancel: &CancellationToken,
) -> Result<F::Output, AiError> {
    tokio::select! {
        _ = cancel.cancelled() => Err(AiError::Cancelled),
        value = future => Ok(value),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn events_serialise_with_a_type_tag() {
        let started = serde_json::to_value(AiEvent::Started).expect("started");
        assert_eq!(started["type"], "started");

        let line = serde_json::to_value(AiEvent::Line {
            line: "{\"type\":\"comment\"}".into(),
        })
        .expect("line");
        assert_eq!(line["type"], "line");
        assert_eq!(line["line"], "{\"type\":\"comment\"}");

        let failed = serde_json::to_value(AiEvent::failed(&AiError::MissingKey)).expect("failed");
        assert_eq!(failed["type"], "failed");
        assert_eq!(failed["code"], "missing_key");
    }

    #[test]
    fn request_builds_system_and_user_turns() {
        let request = ChatRequest {
            system: "rules".into(),
            payload: "{}".into(),
        };
        let messages = request.messages();
        assert_eq!(messages.len(), 2);
        assert_eq!(messages[0].role, "system");
        assert_eq!(messages[1].role, "user");
    }
}

#[cfg(test)]
mod cancellation_tests {
    use super::*;
    use std::time::Duration;

    #[tokio::test]
    async fn returns_cancelled_when_the_token_fires() {
        let token = CancellationToken::new();
        token.cancel();

        let outcome = await_or_cancel(
            async {
                tokio::time::sleep(Duration::from_secs(30)).await;
                1
            },
            &token,
        )
        .await;

        assert!(matches!(outcome, Err(AiError::Cancelled)));
    }

    #[tokio::test]
    async fn returns_the_value_when_not_cancelled() {
        let token = CancellationToken::new();
        let outcome = await_or_cancel(async { 42 }, &token).await;
        assert!(matches!(outcome, Ok(42)));
    }
}
