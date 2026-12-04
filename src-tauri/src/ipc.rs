use serde::Serialize;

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
    pub message: Option<String>,
}
