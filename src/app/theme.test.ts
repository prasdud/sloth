import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyWindowTheme, resolveTheme } from "./theme";
import { getThemePalette, themes } from "./themes";

const mocks = vi.hoisted(() => ({ setTheme: vi.fn() }));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ setTheme: mocks.setTheme }),
}));

function computedScheme(scheme: string): CSSStyleDeclaration {
  const style = document.createElement("div").style;
  style.setProperty("color-scheme", scheme);
  return style;
}

describe("theme preferences", () => {
  beforeEach(() => {
    mocks.setTheme.mockReset();
    mocks.setTheme.mockResolvedValue(undefined);
    delete document.documentElement.dataset["theme"];
  });

  afterEach(() => {
    delete document.documentElement.dataset["theme"];
  });

  it("resolves legacy, missing, discovered, and unknown preferences", () => {
    expect(resolveTheme(undefined)).toBe("eden-white");
    expect(resolveTheme(null)).toBe("eden-white");
    expect(resolveTheme("")).toBe("eden-white");
    expect(resolveTheme("light")).toBe("eden-white");
    expect(resolveTheme("dark")).toBe("eden-green");
    expect(resolveTheme("system")).toBe("eden-white");
    expect(resolveTheme("eden-white")).toBe("eden-white");
    expect(resolveTheme("eden-green")).toBe("eden-green");
    expect(resolveTheme("vibecoded-purple")).toBe("vibecoded-purple");
    expect(resolveTheme("removed-theme")).toBe("eden-white");
  });

  it("applies Eden White by default", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue(computedScheme("light"));

    applyWindowTheme();

    expect(document.documentElement.dataset["theme"]).toBe("eden-white");
    expect(mocks.setTheme).toHaveBeenCalledWith("light");
  });

  it("maps each discovered theme's color-scheme explicitly to native chrome", () => {
    for (const theme of themes) {
      const scheme = getThemePalette(theme.id).scheme;
      vi.spyOn(window, "getComputedStyle").mockReturnValue(computedScheme(scheme));

      applyWindowTheme(theme.id);

      expect(document.documentElement.dataset["theme"]).toBe(theme.id);
      expect(mocks.setTheme).toHaveBeenLastCalledWith(scheme);
    }
    expect(mocks.setTheme).not.toHaveBeenCalledWith(null);
  });

  it("keeps the webview theme when native synchronization fails", async () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue(computedScheme("dark"));
    mocks.setTheme.mockRejectedValue(new Error("missing capability"));

    expect(() => applyWindowTheme("dark")).not.toThrow();
    await Promise.resolve();

    expect(document.documentElement.dataset["theme"]).toBe("eden-green");

    mocks.setTheme.mockImplementation(() => {
      throw new Error("outside tauri");
    });
    expect(() => applyWindowTheme("dark")).not.toThrow();
    expect(document.documentElement.dataset["theme"]).toBe("eden-green");
  });
});
