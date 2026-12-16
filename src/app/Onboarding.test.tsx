import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import type { LibraryHealth, LibraryState } from "../lib/ipc";
import { Onboarding } from "./Onboarding";

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  api: {
    libraryOpen: vi.fn(),
    libraryInspect: vi.fn(),
  },
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: mocks.open }));
vi.mock("../lib/ipc", () => ({ api: mocks.api }));

function health(path: string): LibraryHealth {
  return {
    ok: true,
    libraryPath: path,
    databasePath: `${path}/sloth-note.db`,
    schemaVersion: 1,
    journalMode: "wal",
    readOnly: false,
    message: null,
  };
}

function state(overrides: Partial<LibraryState> = {}): LibraryState {
  return {
    active: null,
    defaultDir: "/Users/me/Documents/Sloth Note",
    recent: [],
    health: null,
    error: null,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function findButton(root: ParentNode, label: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
}

describe("Onboarding", () => {
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    mocks.open.mockReset();
    mocks.api.libraryOpen.mockReset();
    mocks.api.libraryInspect.mockReset();
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mount(
    overrides: Partial<LibraryState> = {},
    onOpened: (library: LibraryHealth) => void = () => {},
  ) {
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => <Onboarding state={state(overrides)} onOpened={onOpened} />,
      root,
    );
    return root;
  }

  it("renders a single drag region, scrollable content, and full recent paths", () => {
    const root = mount({
      recent: ["/Users/me/Archive/Notes", "/Users/me/Work/Writing"],
    });

    expect(root.querySelectorAll(".titlebar-drag")).toHaveLength(1);
    expect(root.querySelector(".titlebar-drag")?.className).toContain("h-10");
    expect(root.querySelector(".overflow-y-auto")).toBeTruthy();
    expect(root.textContent).toContain("Sloth Note");
    expect(root.textContent).toContain("Use this folder");
    expect(root.textContent).toContain("/Users/me/Documents/Sloth Note");

    const recentButtons = Array.from(root.querySelectorAll("li button"));
    expect(recentButtons).toHaveLength(2);
    expect(recentButtons[0]?.getAttribute("title")).toBe("/Users/me/Archive/Notes");
    expect(recentButtons[0]?.textContent).toContain("/Users/me/Archive/Notes");
    expect(recentButtons[1]?.getAttribute("title")).toBe("/Users/me/Work/Writing");
  });

  it("shows Opening… while opening the default folder and disables actions", async () => {
    const pending = deferred<LibraryHealth>();
    mocks.api.libraryOpen.mockReturnValue(pending.promise);
    const onOpened = vi.fn();
    const root = mount({}, onOpened);

    findButton(root, "Use this folder")?.click();
    expect(mocks.api.libraryOpen).toHaveBeenCalledWith(
      "/Users/me/Documents/Sloth Note",
      true,
    );

    const busyButton = await vi.waitFor(() => {
      const button = findButton(root, "Opening…");
      expect(button).toBeTruthy();
      expect(button?.disabled).toBe(true);
      return button!;
    });
    expect(busyButton).toBeTruthy();
    expect(findButton(root, "Choose another folder…")?.disabled).toBe(true);

    pending.resolve(health("/Users/me/Documents/Sloth Note"));
    await vi.waitFor(() => expect(onOpened).toHaveBeenCalledOnce());
  });

  it("shows Notice danger when the library cannot be opened", async () => {
    mocks.api.libraryOpen.mockRejectedValue({ code: "io", message: "Permission denied" });
    const root = mount();

    findButton(root, "Use this folder")?.click();

    const alert = await vi.waitFor(() => {
      const candidate = root.querySelector('[role="alert"]');
      expect(candidate?.textContent).toContain("Permission denied");
      return candidate!;
    });
    expect(alert.className).toContain("text-danger");
  });

  it("inspects a chosen folder and confirms before creating in a non-empty folder", async () => {
    mocks.open.mockResolvedValue("/Users/me/Messy Folder");
    mocks.api.libraryInspect.mockResolvedValue({
      path: "/Users/me/Messy Folder",
      exists: true,
      isDirectory: true,
      hasDatabase: false,
      isEmpty: false,
    });
    const pending = deferred<LibraryHealth>();
    mocks.api.libraryOpen.mockReturnValue(pending.promise);
    const onOpened = vi.fn();
    const root = mount({}, onOpened);

    findButton(root, "Choose another folder…")?.click();

    await vi.waitFor(() => expect(root.textContent).toContain("Use this folder anyway?"));
    expect(mocks.api.libraryOpen).not.toHaveBeenCalled();

    findButton(root, "Create library here")?.click();
    expect(mocks.api.libraryOpen).toHaveBeenCalledWith("/Users/me/Messy Folder", true);
    await vi.waitFor(() => expect(root.textContent).toContain("Creating…"));

    pending.resolve(health("/Users/me/Messy Folder"));
    await vi.waitFor(() => expect(onOpened).toHaveBeenCalledOnce());
  });

  it("creates directly in an empty chosen folder without confirmation", async () => {
    mocks.open.mockResolvedValue("/Users/me/Empty");
    mocks.api.libraryInspect.mockResolvedValue({
      path: "/Users/me/Empty",
      exists: true,
      isDirectory: true,
      hasDatabase: false,
      isEmpty: true,
    });
    const pending = deferred<LibraryHealth>();
    mocks.api.libraryOpen.mockReturnValue(pending.promise);
    const root = mount();

    findButton(root, "Choose another folder…")?.click();

    await vi.waitFor(() => expect(findButton(root, "Creating…")).toBeTruthy());
    expect(root.textContent).not.toContain("Use this folder anyway?");
    expect(mocks.api.libraryOpen).toHaveBeenCalledWith("/Users/me/Empty", true);
  });

  it("opens a recent library without creating it and shows busy feedback", async () => {
    const pending = deferred<LibraryHealth>();
    mocks.api.libraryOpen.mockReturnValue(pending.promise);
    const root = mount({ recent: ["/Users/me/Archive/Notes"] });

    const recentButton = root.querySelector("li button") as HTMLButtonElement;
    recentButton.click();

    expect(mocks.api.libraryOpen).toHaveBeenCalledWith("/Users/me/Archive/Notes", false);
    await vi.waitFor(() => expect(recentButton.textContent).toContain("Opening…"));
    expect(recentButton.disabled).toBe(true);
  });
});
