use crate::ai::redact::redact;

/// Errors from a provider. `Display` is always redacted; the message must be
/// safe to show in the UI and to log.
#[derive(Debug, thiserror::Error)]
pub enum AiError {
    #[error("no API key is configured")]
    MissingKey,
    #[error("{0}")]
    Request(String),
    #[error("the provider returned an error: {0}")]
    Provider(String),
    #[error("the response could not be read: {0}")]
    Stream(String),
    #[error("the request timed out")]
    Timeout,
    #[error("cancelled")]
    Cancelled,
    #[error("the page is too long for one request")]
    TooLong,
}

impl AiError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::MissingKey => "missing_key",
            Self::Request(_) => "request",
            Self::Provider(_) => "provider",
            Self::Stream(_) => "stream",
            Self::Timeout => "timeout",
            Self::Cancelled => "cancelled",
            Self::TooLong => "too_long",
        }
    }

    pub fn request(message: impl Into<String>) -> Self {
        Self::Request(redact(&message.into()))
    }

    pub fn provider(message: impl Into<String>) -> Self {
        Self::Provider(redact(&message.into()))
    }

    pub fn stream(message: impl Into<String>) -> Self {
        Self::Stream(redact(&message.into()))
    }
}

impl From<reqwest::Error> for AiError {
    fn from(error: reqwest::Error) -> Self {
        if error.is_timeout() {
            return Self::Timeout;
        }
        Self::request(error.to_string())
    }
}

impl serde::Serialize for AiError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;

        let mut state = serializer.serialize_struct("AiError", 2)?;
        state.serialize_field("code", self.code())?;
        state.serialize_field("message", &self.to_string())?;
        state.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_never_contain_keys() {
        let error = AiError::request("failed with sk-abcdef1234567890");
        assert!(!error.to_string().contains("sk-abcdef1234567890"));
        assert!(error.to_string().contains("[redacted]"));
    }

    #[test]
    fn codes_are_stable_for_the_frontend() {
        assert_eq!(AiError::MissingKey.code(), "missing_key");
        assert_eq!(AiError::Timeout.code(), "timeout");
    }
}
