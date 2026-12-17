import { getCurrentWindow } from "@tauri-apps/api/window";

/** Applies the webview theme token and keeps the native window chrome in sync. */
export function applyWindowTheme(value: string): void {
  document.documentElement.dataset["theme"] = value;
  const nativeTheme = value === "light" || value === "dark" ? value : null;
  try {
    void getCurrentWindow()
      .setTheme(nativeTheme)
      .catch(() => {
        // Older runtime or missing capability: webview tokens still update.
      });
  } catch {
    // Running outside Tauri (e.g. unit tests or browser preview).
  }
}
