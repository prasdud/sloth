import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import type { BlockDiff, Page, VersionDetail, VersionSummary } from "../lib/ipc";
import { HistoryPanel } from "./HistoryPanel";

const mocks = vi.hoisted(() => ({
  api: {
    versionsList: vi.fn(),
    versionGet: vi.fn(),
    versionDiff: vi.fn(),
    versionCreate: vi.fn(),
    versionRestore: vi.fn(),
    pageGet: vi.fn(),
  },
}));

vi.mock("../lib/ipc", () => ({ api: mocks.api }));

function summary(overrides: Partial<VersionSummary> = {}): VersionSummary {
  return {
    id: "v2",
    source: "manual",
    createdAt: "2026-12-10T09:30:00Z",
    sizeBytes: 2048,
    ...overrides,
  };
}

function detail(overrides: Partial<VersionDetail> = {}): VersionDetail {
  return {
    ...summary(),
    pageId: "page-1",
    docJson: "{}",
    markdownCache: "# Earlier draft\n\nThe old paragraph.",
    ...overrides,
  };
}

function currentPage(markdown: string): Page {
  return {
    id: "page-1",
    parentId: null,
    position: "a",
    title: "Draft",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-12T00:00:00Z",
    deletedAt: null,
    docJson: "{}",
    markdownCache: markdown,
    rev: 3,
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

function findButtonContaining(
  root: ParentNode,
  label: string,
): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll("button")).find((candidate) =>
    candidate.textContent?.includes(label),
  );
}

describe("HistoryPanel", () => {
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    mocks.api.versionsList.mockReset();
    mocks.api.versionGet.mockReset();
    mocks.api.versionDiff.mockReset();
    mocks.api.versionCreate.mockReset();
    mocks.api.versionRestore.mockReset();
    mocks.api.pageGet.mockReset();
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mount(onRestored = () => {}, onClose = () => {}) {
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => <HistoryPanel pageId="page-1" onClose={onClose} onRestored={onRestored} />,
      root,
    );
    return root;
  }

  it("shows a loading state instead of flashing the empty state, then the empty state", async () => {
    const list = deferred<VersionSummary[]>();
    mocks.api.versionsList.mockReturnValue(list.promise);
    const root = mount();

    expect(root.querySelector("aside")?.className).toContain("panel-enter");
    expect(root.textContent).toContain("Loading versions…");
    expect(root.textContent).not.toContain("No versions yet");
    expect(root.querySelector('[role="progressbar"]')).toBeNull();

    list.resolve([]);
    await vi.waitFor(() => expect(root.textContent).toContain("No versions yet"));
    expect(root.textContent).not.toContain("Loading versions…");
    expect(findButton(root, "Save version")).toBeTruthy();
    expect(root.querySelector('button[aria-label="Close History"]')).toBeTruthy();
  });

  it("shows a danger Notice when versions fail to load", async () => {
    mocks.api.versionsList.mockRejectedValue({ code: "db", message: "Disk unavailable" });
    const root = mount();

    const alert = await vi.waitFor(() => {
      const candidate = root.querySelector('[role="alert"]');
      expect(candidate?.textContent).toContain("Disk unavailable");
      return candidate!;
    });
    expect(alert.textContent).toContain("Could not load versions");
    expect(findButton(root, "Retry")).toBeTruthy();
  });

  it("inspects a version with a readable preview, comparison tabs, and sticky restore", async () => {
    mocks.api.versionsList.mockResolvedValue([summary()]);
    mocks.api.versionGet.mockResolvedValue(detail());
    mocks.api.versionDiff.mockResolvedValue({ added: 2, removed: 1 } satisfies BlockDiff);
    mocks.api.pageGet.mockResolvedValue(
      currentPage("## Current draft\n\nThe new paragraph."),
    );
    const root = mount();

    const versionButton = await vi.waitFor(() => {
      const button = findButtonContaining(root, "Saved");
      expect(button).toBeTruthy();
      return button!;
    });
    versionButton.click();

    await vi.waitFor(() => expect(root.textContent).toContain("The old paragraph."));
    expect(mocks.api.versionGet).toHaveBeenCalledWith("v2");
    expect(mocks.api.versionDiff).toHaveBeenCalledWith("page-1", "v2");
    expect(mocks.api.pageGet).toHaveBeenCalledWith("page-1");
    expect(root.textContent).toContain("+2");
    expect(root.textContent).toContain("−1");
    expect(root.textContent).toContain("blocks added");

    const preview = root.querySelector("pre");
    expect(preview?.className).toContain("text-xs");
    expect(preview?.className).not.toContain("max-h-40");
    expect(preview?.textContent).toContain("The old paragraph.");

    const currentTab = root.querySelector(
      '[role="tab"]:not([aria-selected="true"])',
    ) as HTMLButtonElement | null;
    expect(currentTab?.textContent).toBe("Current");
    currentTab?.click();
    await vi.waitFor(() => expect(root.textContent).toContain("The new paragraph."));

    expect(root.textContent).toContain("Restore this version");
    expect(root.textContent).toContain(
      "The current text is saved as a version first, so restoring is undoable.",
    );
  });

  it("restores the selected version and keeps the restore explanation", async () => {
    mocks.api.versionsList.mockResolvedValue([summary()]);
    mocks.api.versionGet.mockResolvedValue(detail());
    mocks.api.versionDiff.mockResolvedValue({ added: 0, removed: 0 });
    mocks.api.pageGet.mockResolvedValue(currentPage("The new paragraph."));
    mocks.api.versionRestore.mockResolvedValue(currentPage("Restored."));
    const onRestored = vi.fn();
    const root = mount(onRestored);

    const versionButton = await vi.waitFor(() => {
      const button = findButtonContaining(root, "Saved");
      expect(button).toBeTruthy();
      return button!;
    });
    versionButton.click();
    const restore = await vi.waitFor(() => {
      const button = findButton(root, "Restore this version");
      expect(button).toBeTruthy();
      return button!;
    });
    restore.click();

    await vi.waitFor(() => expect(mocks.api.versionRestore).toHaveBeenCalledWith("v2"));
    expect(onRestored).toHaveBeenCalledOnce();
    await vi.waitFor(() =>
      expect(root.textContent).toContain(
        "Restored. The previous state is saved as a version.",
      ),
    );
    expect(root.querySelector('aside [role="status"]')?.textContent).toContain(
      "Restored.",
    );
    expect(findButton(root, "Restore this version")).toBeUndefined();
  });

  it("shows busy feedback on Save version and a success Notice", async () => {
    mocks.api.versionsList.mockResolvedValue([]);
    const created = deferred<VersionSummary>();
    mocks.api.versionCreate.mockReturnValue(created.promise);
    const root = mount();

    const save = await vi.waitFor(() => findButton(root, "Save version")!);
    save.click();
    expect(mocks.api.versionCreate).toHaveBeenCalledWith("page-1");
    const busy = await vi.waitFor(() => {
      const button = findButton(root, "Saving…");
      expect(button).toBeTruthy();
      expect(button?.disabled).toBe(true);
      return button!;
    });
    expect(busy).toBeTruthy();

    created.resolve(summary());
    await vi.waitFor(() => expect(root.textContent).toContain("Version saved."));
    expect(root.querySelector('[role="status"]')?.textContent).toContain(
      "Version saved.",
    );
  });

  it("shows save failures as a danger Notice", async () => {
    mocks.api.versionsList.mockResolvedValue([]);
    mocks.api.versionCreate.mockRejectedValue({ code: "db", message: "Disk full" });
    const root = mount();

    (await vi.waitFor(() => findButton(root, "Save version")))!.click();
    const alert = await vi.waitFor(() => {
      const candidate = root.querySelector('[role="alert"]');
      expect(candidate?.textContent).toContain("Disk full");
      return candidate!;
    });
    expect(alert.className).toContain("text-danger");
  });

  it("starts at a bounded default width and can be resized from the separator", async () => {
    mocks.api.versionsList.mockResolvedValue([]);
    const root = mount();

    await vi.waitFor(() => expect(root.textContent).toContain("No versions yet"));
    const aside = root.querySelector("aside") as HTMLElement;
    const separator = root.querySelector('[role="separator"]') as HTMLElement;
    expect(parseInt(aside.style.width, 10)).toBeGreaterThanOrEqual(288);
    expect(parseInt(aside.style.width, 10)).toBeLessThanOrEqual(320);
    expect(aside.className).toContain("max-w-full");
    expect(separator.getAttribute("aria-valuenow")).toBe("320");

    separator.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
    expect(separator.getAttribute("aria-valuenow")).toBe("336");
    expect(aside.style.width).toBe("336px");
  });
});
