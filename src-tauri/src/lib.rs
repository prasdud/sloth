pub mod commands;
pub mod config;
pub mod db;
pub mod error;
pub mod export;
pub mod import_files;
pub mod ipc;
pub mod library;
pub mod prompts;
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
            commands::library::library_inspect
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
