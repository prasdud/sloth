import { invoke } from "@tauri-apps/api/core";

/** IPC contract. Every payload here maps 1:1 to a Rust serde struct. */

export interface AppInfo {
  name: string;
  version: string;
  tauriVersion: string;
  platform: string;
  arch: string;
}

export interface LibraryHealth {
  ok: boolean;
  libraryPath: string;
  databasePath: string;
  schemaVersion: number;
  journalMode: string;
  message: string | null;
}

/**
 * Typed wrappers around Tauri commands. Nothing else in the frontend should
 * call `invoke` directly: this keeps command names and payload shapes in one
 * place, and keeps SQL, URLs, and keys out of the webview.
 */
export const api = {
  appInfo: (): Promise<AppInfo> => invoke<AppInfo>("app_info"),
  libraryHealth: (): Promise<LibraryHealth> => invoke<LibraryHealth>("library_health"),
};

export type Api = typeof api;
