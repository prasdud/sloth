use tauri::State;

use crate::error::AppError;
use crate::ipc::LibraryHealth;
use crate::state::AppState;

/// Opens (creating if needed) the library and reports its schema state.
#[tauri::command]
pub fn library_health(state: State<'_, AppState>) -> Result<LibraryHealth, AppError> {
    state.library()?.health()
}
