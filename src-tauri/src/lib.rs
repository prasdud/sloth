pub mod commands;
pub mod db;
pub mod error;
pub mod ipc;
pub mod library;
pub mod prompts;
pub mod state;

use std::time::Instant;

pub fn run() {
    let started = Instant::now();

    let app = tauri::Builder::default()
        .setup(|app| {
            use tauri::Manager;

            let state = state::AppState::from_environment();
            if let Some(error) = state.init_error() {
                eprintln!("sloth:library-init-error: {error}");
            }
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app::app_info,
            commands::library::library_health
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
