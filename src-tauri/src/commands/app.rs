use crate::ipc::AppInfo;

/// Static build information. No file system or network access, so it is safe to
/// call before a library exists.
#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        name: "Sloth Note".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        tauri_version: tauri::VERSION.to_string(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    }
}
