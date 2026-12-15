pub mod ai;
pub mod backup;
pub mod commands;
pub mod config;
pub mod db;
pub mod error;
pub mod export;
pub mod import_files;
pub mod ipc;
pub mod library;
pub mod prompts;
pub mod security;
pub mod state;

use std::time::Instant;

pub fn run() {
    let started = Instant::now();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            use tauri::Manager;

            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("sloth-note"));
            if let Err(error) = std::fs::create_dir_all(&config_dir) {
                eprintln!("sloth:config-dir-error: {error}");
            }
            app.manage(state::AppState::load(config_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app::app_info,
            commands::library::library_health,
            commands::pages::pages_list,
            commands::pages::pages_trash,
            commands::pages::page_get,
            commands::pages::page_create,
            commands::pages::page_rename,
            commands::pages::page_save,
            commands::pages::page_duplicate,
            commands::pages::page_move,
            commands::pages::page_delete,
            commands::pages::page_restore,
            commands::pages::page_purge,
            commands::pages::pages_search,
            commands::pages::settings_get,
            commands::pages::settings_set,
            commands::pages::page_import,
            commands::library::library_state,
            commands::library::library_open,
            commands::library::library_export,
            commands::library::read_import_files,
            commands::library::library_inspect,
            commands::ai::ai_key_status,
            commands::ai::ai_set_key,
            commands::ai::ai_delete_key,
            commands::ai::ai_check_key,
            commands::ai::ai_settings_get,
            commands::ai::ai_settings_set,
            commands::ai::ai_stream,
            commands::ai::ai_cancel,
            commands::ai::prompts_get,
            commands::ai::prompt_set,
            commands::ai::prompt_reset,
            commands::versions::versions_list,
            commands::versions::version_get,
            commands::versions::version_create,
            commands::versions::version_restore,
            commands::versions::version_diff,
            commands::review::annotations_list,
            commands::review::annotations_replace,
            commands::review::annotations_reanchor,
            commands::review::annotation_set_status,
            commands::review::flags_replace,
            commands::backup::backup_now,
            commands::backup::backup_ensure,
            commands::backup::backup_list,
            commands::backup::backup_latest,
            commands::backup::backup_restore,
            commands::refactor::cuts_create,
            commands::refactor::cuts_list,
            commands::refactor::cut_restore,
            commands::refactor::cuts_export
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Sloth Note");

    app.run(move |_handle, event| {
        // Perf harness hook: cold start to a ready webview, printed once.
        if let tauri::RunEvent::Ready = event {
            eprintln!("sloth:ready-ms={}", started.elapsed().as_millis());
        }
    });
}
