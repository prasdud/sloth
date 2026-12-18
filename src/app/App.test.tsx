import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import type { LibraryHealth, LibraryState } from "../lib/ipc";
import App from "./App";

const mocks = vi.hoisted(() => ({
  api: {
    libraryState: vi.fn(),
    settingsGet: vi.fn(),
  },
}));

vi.mock("../lib/ipc", () => ({ api: mocks.api }));

vi.mock("./Workspace", () => ({
  Workspace: (props: { health: LibraryHealth }) => {
    const element = document.createElement("div");
    element.dataset["workspace"] = props.health.libraryPath;
    return element;
  },
}));

vi.mock("./Onboarding", () => ({
  Onboarding: () => {
    const element = document.createElement("div");
    element.dataset["onboarding"] = "true";
    return element;
  },
}));

const healthy: LibraryHealth = {
  ok: true,
  libraryPath: "/Library",
  databasePath: "/Library/sloth-note.db",
  schemaVersion: 1,
  journalMode: "wal",
  readOnly: false,
  message: null,
};

describe("App startup", () => {
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    mocks.api.libraryState.mockReset();
    mocks.api.settingsGet.mockReset();
    delete document.documentElement.dataset["theme"];
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
    delete document.documentElement.dataset["theme"];
  });

  function mount() {
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(() => <App />, root);
    return root;
  }

  it("applies the stored theme before exposing the workspace", async () => {
    let releaseTheme!: (value: string) => void;
    const pendingTheme = new Promise<string>((resolve) => {
      releaseTheme = resolve;
    });
    const state: LibraryState = {
      active: "/Library",
      defaultDir: "/Library",
      recent: [],
      health: healthy,
      error: null,
    };
    mocks.api.libraryState.mockResolvedValue(state);
    mocks.api.settingsGet.mockReturnValue(pendingTheme);

    const root = mount();
    await vi.waitFor(() => {
      expect(mocks.api.settingsGet).toHaveBeenCalledWith("ui.theme");
    });
    expect(root.querySelector("[data-workspace]")).toBeNull();

    releaseTheme("eden-green");
    await vi.waitFor(() => {
      expect(root.querySelector('[data-workspace="/Library"]')).toBeTruthy();
    });
    expect(document.documentElement.dataset["theme"]).toBe("eden-green");
  });

  it("resolves legacy, missing, and unknown stored themes before the workspace", async () => {
    const cases: Array<[string | null, string]> = [
      ["dark", "eden-green"],
      ["light", "eden-white"],
      ["system", "eden-white"],
      [null, "eden-white"],
      ["removed-theme", "eden-white"],
    ];
    for (const [stored, expected] of cases) {
      dispose?.();
      dispose = undefined;
      document.body.innerHTML = "";
      const state: LibraryState = {
        active: "/Library",
        defaultDir: "/Library",
        recent: [],
        health: healthy,
        error: null,
      };
      mocks.api.libraryState.mockResolvedValue(state);
      mocks.api.settingsGet.mockResolvedValue(stored);

      const root = mount();
      await vi.waitFor(() => {
        expect(root.querySelector('[data-workspace="/Library"]')).toBeTruthy();
      });
      expect(document.documentElement.dataset["theme"]).toBe(expected);
    }
  });

  it("falls back to Eden White when reading the preference fails", async () => {
    const state: LibraryState = {
      active: "/Library",
      defaultDir: "/Library",
      recent: [],
      health: healthy,
      error: null,
    };
    mocks.api.libraryState.mockResolvedValue(state);
    mocks.api.settingsGet.mockRejectedValue(new Error("read failed"));

    const root = mount();
    await vi.waitFor(() => {
      expect(root.querySelector('[data-workspace="/Library"]')).toBeTruthy();
    });
    expect(document.documentElement.dataset["theme"]).toBe("eden-white");
  });

  it("keeps onboarding available without a healthy library", async () => {
    const state: LibraryState = {
      active: null,
      defaultDir: "/Library",
      recent: [],
      health: null,
      error: null,
    };
    mocks.api.libraryState.mockResolvedValue(state);

    const root = mount();
    await vi.waitFor(() => {
      expect(root.querySelector("[data-onboarding]")).toBeTruthy();
    });
    expect(mocks.api.settingsGet).not.toHaveBeenCalled();
  });

  it("blurs the window and shows only the Sloth Note app icon when unfocused", async () => {
    const state: LibraryState = {
      active: "/Library",
      defaultDir: "/Library",
      recent: [],
      health: healthy,
      error: null,
    };
    mocks.api.libraryState.mockResolvedValue(state);
    mocks.api.settingsGet.mockResolvedValue("eden-white");

    const root = mount();
    await vi.waitFor(() => {
      expect(root.querySelector('[data-workspace="/Library"]')).toBeTruthy();
    });

    const mask = root.querySelector<HTMLElement>("[data-window-blur-mask]")!;
    const shell = root.querySelector<HTMLElement>("[data-window-blurred]")!;
    expect(mask.dataset["visible"]).toBe("false");
    expect(shell.dataset["windowBlurred"]).toBe("false");

    window.dispatchEvent(new Event("blur"));
    expect(mask.dataset["visible"]).toBe("true");
    expect(shell.dataset["windowBlurred"]).toBe("true");
    expect(shell.classList.contains("blur-md")).toBe(true);
    expect(mask.querySelector('img[alt="Sloth Note"]')).toBeTruthy();

    window.dispatchEvent(new Event("focus"));
    expect(mask.dataset["visible"]).toBe("false");
    expect(shell.dataset["windowBlurred"]).toBe("false");
    expect(shell.classList.contains("blur-md")).toBe(false);
  });
});
