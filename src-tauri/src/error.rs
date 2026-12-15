use std::result;

/// Domain errors. Anything that crosses IPC is serialised as
/// `{ code, message }` and the message is never allowed to contain page text,
/// API keys, or request headers. SQL values are never formatted into these
/// strings; only static context and driver diagnostics are.
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("database error: {0}")]
    Database(String),

    #[error("could not prepare the library at {path}: {detail}")]
    LibraryIo { path: String, detail: String },

    #[error("migration {version} failed: {detail}")]
    Migration { version: i64, detail: String },

    #[error("database schema version {found} is newer than this app supports (latest supported: {supported}); update Sloth Note to open this library")]
    SchemaTooNew { found: i64, supported: i64 },

    #[error("{0}")]
    Library(String),

    #[error("save conflict: the page is at revision {current_rev}")]
    Conflict { current_rev: i64 },

    #[error("page not found")]
    NotFound,

    #[error("the library is open read-only: {0}")]
    ReadOnly(String),

    #[error("{0}")]
    InvalidInput(String),

    #[error("{0}")]
    Keychain(String),

    #[error("{0}")]
    Ai(String),

    #[error("unknown AI provider \"{0}\"; select a valid provider in Settings")]
    UnknownProvider(String),
}

pub type Result<T> = result::Result<T, AppError>;

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Database(_) => "database",
            Self::LibraryIo { .. } => "library_io",
            Self::Migration { .. } => "migration",
            Self::SchemaTooNew { .. } => "schema_too_new",
            Self::Library(_) => "library",
            Self::Conflict { .. } => "conflict",
            Self::NotFound => "not_found",
            Self::ReadOnly(_) => "read_only",
            Self::InvalidInput(_) => "invalid_input",
            Self::Keychain(_) => "keychain",
            Self::Ai(_) => "ai",
            Self::UnknownProvider(_) => "unknown_provider",
        }
    }
}

impl From<crate::ai::AiError> for AppError {
    fn from(error: crate::ai::AiError) -> Self {
        Self::Ai(error.to_string())
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Database(error.to_string())
    }
}

impl serde::Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> result::Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;

        let mut state = serializer.serialize_struct("AppError", 2)?;
        state.serialize_field("code", self.code())?;
        state.serialize_field("message", &self.to_string())?;
        state.end()
    }
}
