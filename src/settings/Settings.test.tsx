import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import type { BackupFile, LibraryHealth, Prompts } from "../lib/ipc";
import { Settings } from "./Settings";

const mocks = vi.hoisted(() => ({
  settingsGet: vi.fn(),
  saveSettings: vi.fn(),
  keyStatus: vi.fn(),
  setKey: vi.fn(),
  deleteKey: vi.fn(),
  checkKey: vi.fn(),
  prompts: vi.fn(),
  setPrompt: vi.fn(),
  resetPrompt: vi.fn(),
  settingsSet: vi.fn(),
  setTheme: vi.fn(),
  backupList: vi.fn(),
  backupNow: vi.fn(),
  backupRestore: vi.fn(),
  libraryExport: vi.fn(),
}));

vi.mock("../lib/ipc", () => ({
  ai: {
    settings: mocks.settingsGet,
    saveSettings: mocks.saveSettings,
    keyStatus: mocks.keyStatus,
    setKey: mocks.setKey,
    deleteKey: mocks.deleteKey,
    checkKey: mocks.checkKey,
    prompts: mocks.prompts,
    setPrompt: mocks.setPrompt,
    resetPrompt: mocks.resetPrompt,
  },
  api: {
    settingsSet: mocks.settingsSet,
    backupList: mocks.backupList,
    backupNow: mocks.backupNow,
    backupRestore: mocks.backupRestore,
    libraryExport: mocks.libraryExport,
  },
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ setTheme: mocks.setTheme }),
}));

const HEALTH: LibraryHealth = {
  ok: true,
  libraryPath: "/Users/writer/Documents/Sloth Note",
  databasePath: "/Users/writer/Documents/Sloth Note/sloth-note.db",
  schemaVersion: 3,
  journalMode: "wal",
  readOnly: false,
  message: null,
};

const PROMPTS: Prompts = {
  review: { text: "Review prompt text", isDefault: true },
  refactor: { text: "Refactor prompt text", isDefault: false },
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("Settings", () => {
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    mocks.settingsGet.mockResolvedValue({
      provider: "deepseek",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-chat",
      keyConfigured: false,
    });
    mocks.keyStatus.mockResolvedValue({ configured: false });
    mocks.prompts.mockResolvedValue(PROMPTS);
    mocks.backupList.mockResolvedValue([]);
    mocks.settingsSet.mockResolvedValue(undefined);
    mocks.setTheme.mockResolvedValue(undefined);
    delete document.documentElement.dataset["theme"];
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
    delete document.documentElement.dataset["theme"];
    vi.unstubAllGlobals();
  });

  function mount(onClose: () => void = () => {}) {
    const opener = document.createElement("button");
    opener.textContent = "Open settings";
    document.body.append(opener);
    opener.focus();
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => <Settings health={HEALTH} version="0.1.0" onClose={onClose} />,
      root,
    );
    return { root, opener };
  }

  function tab(root: HTMLElement, id: string) {
    return root.querySelector<HTMLButtonElement>(`#settings-tab-${id}`)!;
  }

  it("uses the shared modal with a close icon and restores focus on close", () => {
    const onClose = vi.fn();
    const { root, opener } = mount(onClose);
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const close = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Close settings"]',
    )!;
    expect(close).toBeTruthy();
    expect(close.querySelector("svg")).toBeTruthy();
    close.click();
    expect(onClose).toHaveBeenCalledOnce();
    dispose?.();
    dispose = undefined;
    expect(document.activeElement).toBe(opener);
  });

  it("closes on Escape through the shared modal", () => {
    const onClose = vi.fn();
    const { root } = mount(onClose);
    const close = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Close settings"]',
    )!;
    close.focus();
    close.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("navigates tabs with roving tabindex, arrow keys, Home, and End", () => {
    const { root } = mount();
    const tablist = root.querySelector<HTMLElement>('[role="tablist"]')!;
    expect(tablist.getAttribute("aria-orientation")).toBe("vertical");
    expect(
      Array.from(root.querySelectorAll('[role="tab"]')).map((item) => item.textContent),
    ).toEqual(["General", "Themes", "AI Provider", "Prompts", "Data", "About"]);
    expect(tab(root, "general").tabIndex).toBe(0);
    expect(tab(root, "themes").tabIndex).toBe(-1);
    expect(tab(root, "ai").tabIndex).toBe(-1);
    expect(tab(root, "general").getAttribute("aria-controls")).toBe(
      "settings-panel-general",
    );

    tab(root, "general").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    expect(tab(root, "themes").getAttribute("aria-selected")).toBe("true");
    expect(tab(root, "themes").tabIndex).toBe(0);
    expect(tab(root, "general").tabIndex).toBe(-1);
    expect(document.activeElement).toBe(tab(root, "themes"));
    expect(root.querySelector("h3")?.textContent).toBe("Themes");

    tab(root, "themes").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    expect(tab(root, "ai").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab(root, "ai"));
    expect(root.querySelector("h3")?.textContent).toBe("AI Provider");

    tab(root, "ai").dispatchEvent(
      new KeyboardEvent("keydown", { key: "End", bubbles: true }),
    );
    expect(tab(root, "about").getAttribute("aria-selected")).toBe("true");
    expect(root.querySelector("h3")?.textContent).toBe("About");

    tab(root, "about").dispatchEvent(
      new KeyboardEvent("keydown", { key: "Home", bubbles: true }),
    );
    expect(tab(root, "general").getAttribute("aria-selected")).toBe("true");

    tab(root, "general").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
    );
    expect(tab(root, "about").getAttribute("aria-selected")).toBe("true");
  });

  it("uses horizontal arrow keys when narrow", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const { root } = mount();
    const tablist = root.querySelector<HTMLElement>('[role="tablist"]')!;
    expect(tablist.getAttribute("aria-orientation")).toBe("horizontal");

    tab(root, "general").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    expect(tab(root, "themes").getAttribute("aria-selected")).toBe("true");

    tab(root, "themes").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    expect(tab(root, "ai").getAttribute("aria-selected")).toBe("true");

    tab(root, "ai").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
    expect(tab(root, "themes").getAttribute("aria-selected")).toBe("true");

    tab(root, "themes").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
    expect(tab(root, "general").getAttribute("aria-selected")).toBe("true");

    tab(root, "general").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    expect(tab(root, "general").getAttribute("aria-selected")).toBe("true");
  });

  it("lists discovered named themes with hue previews and applies and saves immediately", async () => {
    document.documentElement.dataset["theme"] = "eden-white";
    mocks.settingsSet.mockClear();
    const { root } = mount();
    tab(root, "themes").click();

    const group = root.querySelector<HTMLElement>(
      '[role="radiogroup"][aria-label="Theme"]',
    )!;
    expect(group).toBeTruthy();
    const radios = Array.from(
      group.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    expect(
      radios.map((radio) => [
        radio.dataset["themeOption"],
        radio.getAttribute("aria-checked"),
      ]),
    ).toEqual([
      ["eden-green", "false"],
      ["eden-white", "true"],
      ["vibecoded-purple", "false"],
    ]);

    const stage = root.querySelector<HTMLElement>("[data-theme-preview]")!;
    expect(stage.dataset["themePreview"]).toBe("eden-white");
    const swatches = Array.from(stage.querySelectorAll<HTMLElement>("[data-swatch]"));
    expect(swatches.map((swatch) => swatch.dataset["swatch"])).toEqual([
      "canvas",
      "surface",
      "ink",
      "accent",
      "warning",
      "danger",
    ]);

    // Hover previews the theme's hues in the live stage without committing it.
    radios[0]!.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
    expect(stage.dataset["themePreview"]).toBe("eden-green");
    expect(document.documentElement.dataset["theme"]).toBe("eden-white");
    expect(mocks.settingsSet).not.toHaveBeenCalled();

    radios[0]!.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));
    expect(stage.dataset["themePreview"]).toBe("eden-white");

    // Clicking or arrow-navigating selects, applies, and persists the theme immediately.
    radios[0]!.click();
    await flush();
    expect(document.documentElement.dataset["theme"]).toBe("eden-green");
    expect(mocks.settingsSet).toHaveBeenCalledWith("ui.theme", "eden-green");
    expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
    expect(stage.dataset["themePreview"]).toBe("eden-green");

    radios[0]!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await flush();
    expect(document.documentElement.dataset["theme"]).toBe("eden-white");
    expect(mocks.settingsSet).toHaveBeenLastCalledWith("ui.theme", "eden-white");
    expect(radios[1]!.getAttribute("aria-checked")).toBe("true");
  });

  it("shows the canonical named theme for legacy preferences", () => {
    document.documentElement.dataset["theme"] = "dark";
    const { root } = mount();
    tab(root, "themes").click();
    const radios = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[role="radio"][data-theme-option]'),
    );
    expect(
      radios.map((radio) => [
        radio.dataset["themeOption"],
        radio.getAttribute("aria-checked"),
      ]),
    ).toEqual([
      ["eden-green", "true"],
      ["eden-white", "false"],
      ["vibecoded-purple", "false"],
    ]);
  });

  it("shows the library path through PathText with a copy action", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const { root } = mount();
    const copy = root.querySelector<HTMLButtonElement>('button[aria-label="Copy path"]')!;
    expect(copy).toBeTruthy();
    expect(root.textContent).toContain(HEALTH.libraryPath);
    copy.click();
    expect(writeText).toHaveBeenCalledWith(HEALTH.libraryPath);
  });

  it("removes the developer stream test from the AI provider tab", async () => {
    const { root } = mount();
    tab(root, "ai").click();
    await flush();
    expect(root.textContent).not.toContain("Developer");
    expect(root.textContent).not.toContain("stream test");
    expect(root.textContent).not.toContain("Send test");
    expect(root.textContent).toContain("Save provider settings");
  });

  it("preserves prompt switching and validation", async () => {
    const { root } = mount();
    tab(root, "prompts").click();
    await flush();
    const textarea = root.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(textarea.value).toBe("Review prompt text");

    const refactor = Array.from(root.querySelectorAll("button")).find(
      (button) => button.textContent === "refactor",
    )!;
    refactor.click();
    expect(textarea.value).toBe("Refactor prompt text");
    expect(root.textContent).toContain("customised");

    textarea.value = "   ";
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(root.textContent).toContain("Prompt cannot be empty");
    const save = Array.from(root.querySelectorAll("button")).find(
      (button) => button.textContent === "Save prompt",
    )!;
    expect(save.disabled).toBe(true);
  });

  it("does not claim there are no backups while loading", async () => {
    let resolveBackups: (value: BackupFile[]) => void = () => {};
    mocks.backupList.mockReturnValue(
      new Promise<BackupFile[]>((resolve) => {
        resolveBackups = resolve;
      }),
    );
    const { root } = mount();
    tab(root, "data").click();
    await flush();
    expect(root.textContent).toContain("Loading backups…");
    expect(root.textContent).not.toContain("No backups yet");

    resolveBackups([]);
    await flush();
    expect(root.textContent).not.toContain("Loading backups…");
    expect(root.textContent).toContain("No backups yet");
  });

  it("confirms backup restore in the shared dialog without native confirm", async () => {
    const backup: BackupFile = {
      name: "sloth-note-2026-12-16.db",
      path: "/Users/writer/Documents/Sloth Note/backups/sloth-note-2026-12-16.db",
      kind: "database",
      date: "2026-12-16T10:00:00Z",
      sizeBytes: 4096,
    };
    mocks.backupList.mockResolvedValue([backup]);
    mocks.backupRestore.mockReturnValue(new Promise(() => {}));
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { root } = mount();
    tab(root, "data").click();
    await flush();

    const restore = root.querySelector<HTMLButtonElement>(
      `button[aria-label="Restore backup from ${backup.date}"]`,
    )!;
    restore.click();
    expect(confirmSpy).not.toHaveBeenCalled();
    const dialog = root.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="Restore this backup?"]',
    )!;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain(backup.name);

    const confirm = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Restore backup",
    )!;
    confirm.click();
    expect(mocks.backupRestore).toHaveBeenCalledWith(backup.path);
    expect(
      root.querySelector('[role="dialog"][aria-label="Restore this backup?"]'),
    ).toBeNull();
  });
});
