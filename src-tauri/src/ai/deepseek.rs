use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use futures_util::StreamExt;
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tokio_util::sync::CancellationToken;

use super::sse::{ByteBuffer, LineAssembler, SseDecoder, SseEvent};
use super::{
    AiError, AiEvent, ChatRequest, LlmProvider, MAX_OUTPUT_TOKENS, MAX_TOTAL_BYTES, TEMPERATURE,
};
use crate::security::SecretStore;

pub const ACCOUNT: &str = "deepseek";

pub struct DeepSeekProvider {
    client: reqwest::Client,
    base_url: String,
    model: String,
    secrets: Arc<dyn SecretStore>,
}

impl DeepSeekProvider {
    pub fn new(secrets: Arc<dyn SecretStore>, base_url: String, model: String) -> Self {
        let client = reqwest::Client::builder()
            .user_agent("Sloth Note")
            .build()
            .unwrap_or_default();

        Self {
            client,
            base_url,
            model,
            secrets,
        }
    }

    pub fn endpoint(&self) -> String {
        format!("{}/chat/completions", self.base_url.trim_end_matches('/'))
    }

    /// Shape of the OpenAI-compatible request body. Pure, so it is testable
    /// without a network.
    pub fn build_body(&self, request: &ChatRequest, stream: bool) -> Value {
        json!({
            "model": self.model,
            "stream": stream,
            "temperature": TEMPERATURE,
            "max_tokens": MAX_OUTPUT_TOKENS,
            "messages": request.messages(),
        })
    }

    pub(crate) async fn require_key(&self) -> Result<String, AiError> {
        match self.secrets.get(ACCOUNT) {
            Ok(Some(key)) if !key.trim().is_empty() => Ok(key),
            Ok(_) => Err(AiError::MissingKey),
            Err(error) => Err(AiError::request(error.to_string())),
        }
    }
}

#[async_trait]
impl LlmProvider for DeepSeekProvider {
    fn id(&self) -> &'static str {
        "deepseek"
    }

    async fn stream_chat(
        &self,
        request: ChatRequest,
        channel: Channel<AiEvent>,
        cancel: CancellationToken,
    ) -> Result<(), AiError> {
        let key = self.require_key().await?;
        send(&channel, AiEvent::Started)?;

        let deadline =
            tokio::time::Instant::now() + Duration::from_secs(super::REQUEST_TIMEOUT_SECS);

        let response = tokio::select! {
            _ = cancel.cancelled() => {
                let _ = channel.send(AiEvent::Cancelled);
                return Err(AiError::Cancelled);
            }
            result = self
                .client
                .post(self.endpoint())
                .bearer_auth(&key)
                .header("Accept", "text/event-stream")
                .json(&self.build_body(&request, true))
                .send() => result?,
        };

        let status = response.status();
        if !status.is_success() {
            let body = response.text().await.unwrap_or_default();
            let detail = body.chars().take(400).collect::<String>();
            let error = AiError::provider(format!(
                "provider returned HTTP {}: {}",
                status.as_u16(),
                detail.trim()
            ));
            let _ = channel.send(AiEvent::failed(&error));
            return Err(error);
        }

        let mut stream = response.bytes_stream();
        let mut bytes = ByteBuffer::default();
        let mut decoder = SseDecoder::new();
        let mut assembler = LineAssembler::new();
        let mut total = 0usize;

        loop {
            let chunk = tokio::select! {
                _ = cancel.cancelled() => {
                    let _ = channel.send(AiEvent::Cancelled);
                    return Err(AiError::Cancelled);
                }
                _ = tokio::time::sleep_until(deadline) => {
                    let error = AiError::Timeout;
                    let _ = channel.send(AiEvent::failed(&error));
                    return Err(error);
                }
                chunk = stream.next() => chunk,
            };

            let Some(chunk) = chunk else {
                break;
            };

            let chunk = chunk?;
            total += chunk.len();
            if total > MAX_TOTAL_BYTES {
                let error = AiError::stream("the provider response exceeded the size limit");
                let _ = channel.send(AiEvent::failed(&error));
                return Err(error);
            }

            let text = bytes.push(&chunk);
            for event in decoder.push(&text) {
                match event {
                    SseEvent::Done => {
                        emit_remainder(&channel, &mut assembler)?;
                        send(&channel, AiEvent::Finished)?;
                        return Ok(());
                    }
                    SseEvent::Data(payload) => match delta_content(&payload) {
                        Ok(Some(content)) => {
                            let lines = assembler.push(&content).map_err(AiError::stream)?;
                            for line in lines {
                                if !line.trim().is_empty() {
                                    send(&channel, AiEvent::Line { line })?;
                                }
                            }
                        }
                        Ok(None) => {}
                        Err(error) => {
                            let _ = channel.send(AiEvent::failed(&error));
                            return Err(error);
                        }
                    },
                }
            }
        }

        emit_remainder(&channel, &mut assembler)?;
        send(&channel, AiEvent::Finished)?;
        Ok(())
    }

    async fn check_key(&self) -> Result<(), AiError> {
        let key = self.require_key().await?;

        let body = json!({
            "model": self.model,
            "stream": false,
            "temperature": 0,
            "max_tokens": 1,
            "messages": [{ "role": "user", "content": "ping" }],
        });

        let response = tokio::time::timeout(
            Duration::from_secs(20),
            self.client
                .post(self.endpoint())
                .bearer_auth(&key)
                .json(&body)
                .send(),
        )
        .await
        .map_err(|_| AiError::Timeout)??;

        if response.status().is_success() {
            Ok(())
        } else if response.status().as_u16() == 401 || response.status().as_u16() == 403 {
            Err(AiError::provider(
                "the provider rejected this key (check that it is a DeepSeek API key)",
            ))
        } else {
            Err(AiError::provider(format!(
                "provider returned HTTP {}",
                response.status().as_u16()
            )))
        }
    }
}

fn send(channel: &Channel<AiEvent>, event: AiEvent) -> Result<(), AiError> {
    channel
        .send(event)
        .map_err(|error| AiError::stream(error.to_string()))
}

fn emit_remainder(
    channel: &Channel<AiEvent>,
    assembler: &mut LineAssembler,
) -> Result<(), AiError> {
    if let Some(line) = assembler.finish() {
        send(channel, AiEvent::Line { line })?;
    }
    Ok(())
}

/// Pulls `choices[0].delta.content` out of one SSE payload. Provider errors
/// carried inside the stream become redacted failures.
fn delta_content(payload: &str) -> Result<Option<String>, AiError> {
    let value: Value =
        serde_json::from_str(payload).map_err(|_| AiError::stream("malformed stream payload"))?;

    if let Some(error) = value.get("error") {
        let message = error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("the provider reported an error");
        return Err(AiError::provider(message));
    }

    Ok(value
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|choices| choices.first())
        .and_then(|choice| choice.get("delta"))
        .and_then(|delta| delta.get("content"))
        .and_then(Value::as_str)
        .map(str::to_string))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::security::MemorySecrets;

    fn provider() -> DeepSeekProvider {
        let secrets = Arc::new(MemorySecrets::new());
        secrets.set(ACCOUNT, "sk-test1234567890").expect("set");
        DeepSeekProvider::new(
            secrets,
            "https://api.example.test/".into(),
            "deepseek-chat".into(),
        )
    }

    #[test]
    fn builds_an_openai_compatible_streaming_body() {
        let provider = provider();
        let body = provider.build_body(
            &ChatRequest {
                system: "rules".into(),
                payload: "{\"mode\":\"review\"}".into(),
            },
            true,
        );

        assert_eq!(body["model"], "deepseek-chat");
        assert_eq!(body["stream"], true);
        let temperature = body["temperature"].as_f64().expect("temperature");
        assert!((temperature - 0.3).abs() < 1e-6);
        assert_eq!(body["max_tokens"], 4096);
        assert_eq!(body["messages"].as_array().map(Vec::len), Some(2));
    }

    #[tokio::test]
    async fn reports_a_missing_key_without_touching_the_network() {
        let secrets = Arc::new(MemorySecrets::new());
        let provider =
            DeepSeekProvider::new(secrets, "https://api.example.test".into(), "m".into());
        let error = provider.require_key().await.expect_err("missing key");
        assert_eq!(error.code(), "missing_key");
    }

    #[tokio::test]
    async fn reads_the_key_from_the_secret_store() {
        let provider = provider();
        assert_eq!(
            provider.require_key().await.expect("key"),
            "sk-test1234567890"
        );
    }

    #[test]
    fn endpoint_tolerates_trailing_slashes() {
        let provider = provider();
        assert_eq!(
            provider.endpoint(),
            "https://api.example.test/chat/completions"
        );
    }

    #[test]
    fn extracts_streamed_content() {
        let payload = "{\"choices\":[{\"delta\":{\"content\":\"hello\"}}]}";
        assert_eq!(delta_content(payload).expect("delta"), Some("hello".into()));

        let empty = "{\"choices\":[{\"delta\":{}}]}";
        assert_eq!(delta_content(empty).expect("delta"), None);
    }

    #[test]
    fn surfaces_streamed_provider_errors_without_secrets() {
        let payload = "{\"error\":{\"message\":\"bad key sk-abcdef1234567890\"}}";
        let error = delta_content(payload).expect_err("error");
        assert!(!error.to_string().contains("sk-abcdef1234567890"));
    }

    #[test]
    fn rejects_malformed_payloads() {
        assert!(delta_content("not json").is_err());
    }
}
