import { getCurrentWindow } from "@tauri-apps/api/window";

import { isThemeId } from "./themes";

const DEFAULT_THEME = "eden-white";
const LEGACY_THEMES: Record<string, string> = {
  light: "eden-white",
  dark: "eden-green",
  system: "eden-white",
};

/** Resolves legacy, missing, and unknown preferences to a bundled theme ID. */
export function resolveTheme(value: string | null | undefined): string {
  if (!value) return DEFAULT_THEME;
  if (isThemeId(value)) return value;
  const mapped = LEGACY_THEMES[value];
  return mapped && isThemeId(mapped) ? mapped : DEFAULT_THEME;
}

/** Applies the webview theme token and keeps the native window chrome in sync. */
export function applyWindowTheme(value?: string | null): void {
  const id = resolveTheme(value);
  const root = document.documentElement;
  root.dataset["theme"] = id;
  const scheme = getComputedStyle(root).getPropertyValue("color-scheme").trim();
  const nativeTheme = scheme === "dark" ? "dark" : "light";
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
