import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Api, Page, PageSummary } from "../lib/ipc";
import { createPagesStore } from "./store";

function summary(overrides: Partial<PageSummary> & { id: string }): PageSummary {
  return {
    parentId: null,
    position: "V",
    title: overrides.id,
    createdAt: "2026-12-04T00:00:00Z",
    updatedAt: "2026-12-04T00:00:00Z",
    deletedAt: null,
    ...overrides,
  };
}

function page(overrides: Partial<Page> & { id: string }): Page {
  return {
    ...summary({ id: overrides.id }),
    docJson: '{"type":"doc"}',
    markdownCache: "",
    rev: 1,
    ...overrides,
  };
}

function fakeClient() {
  const pages = new Map<string, Page>([
    ["a", page({ id: "a", title: "Alpha", markdownCache: "alpha body", rev: 3 })],
    ["b", page({ id: "b", title: "Beta", position: "W", markdownCache: "beta body" })],
  ]);

  const client = {
    pagesList: vi.fn(async () =>
      [...pages.values()].map((entry) => ({ ...summary(entry) })),
    ),
    pagesTrash: vi.fn(async () => [] as PageSummary[]),
    pageGet: vi.fn(async (id: string) => {
      const found = pages.get(id);
      if (!found) throw { code: "not_found", message: "page not found" };
      return { ...found };
    }),
    pageCreate: vi.fn(async (parentId: string | null, title: string) => {
      const created = page({ id: `new-${pages.size + 1}`, title, parentId });
      pages.set(created.id, created);
      return { ...created };
    }),
    pageRename: vi.fn(async (id: string, title: string) => {
      const found = pages.get(id);
      if (!found) throw { code: "not_found", message: "page not found" };
      found.title = title.trim() === "" ? "Untitled" : title.trim();
      return { ...found };
    }),
    pageSave: vi.fn(
      async (id: string, expectedRev: number, docJson: string, markdown: string) => {
        const found = pages.get(id);
        if (!found) throw { code: "not_found", message: "page not found" };
        if (found.rev !== expectedRev) {
          throw {
            code: "conflict",
            message: `save conflict: the page is at revision ${found.rev}`,
          };
        }
        found.rev += 1;
        found.docJson = docJson;
        found.markdownCache = markdown;
        found.updatedAt = "2026-12-05T00:00:00Z";
        return { rev: found.rev, updatedAt: found.updatedAt };
      },
    ),
    pageDelete: vi.fn(async (id: string) => {
      pages.delete(id);
      return [id];
    }),
    pageDuplicate: vi.fn(async (id: string) => ({ ...page({ id: `${id}-copy` }) })),
    pageMove: vi.fn(async (id: string, relation: string, targetId: string) => {
      const found = pages.get(id);
      if (!found) throw { code: "not_found", message: "page not found" };
      found.parentId = relation === "inside" ? targetId : null;
      return { ...found };
    }),
    pageRestore: vi.fn(async (id: string) => page({ id })),
    pagePurge: vi.fn(async () => undefined),
    pageImport: vi.fn(async () => ({
      pageId: "imported",
      title: "Imported",
      usedImportedId: true,
    })),
    readImportFiles: vi.fn(async () => []),
    pagesSearch: vi.fn(async () => []),
    settingsGet: vi.fn(async () => null),
    settingsSet: vi.fn(async () => undefined),
    appInfo: vi.fn(async () => ({
      name: "Sloth Note",
      version: "0.1.0",
      tauriVersion: "2",
      platform: "macos",
      arch: "aarch64",
    })),
    libraryState: vi.fn(async () => ({
      active: null,
      defaultDir: null,
      recent: [],
      health: null,
      error: null,
    })),
    libraryHealth: vi.fn(async () => {
      throw new Error("unused");
    }),
    libraryOpen: vi.fn(async () => {
      throw new Error("unused");
    }),
    libraryExport: vi.fn(async () => ({
      pages: 0,
      destination: "/tmp",
      manifestPath: "/tmp/m",
    })),
    libraryInspect: vi.fn(async () => ({
      path: "/tmp",
      exists: true,
      isDirectory: true,
      hasDatabase: false,
      isEmpty: true,
    })),
  };

  return { client: client as unknown as Api, spy: client, pages };
}

describe("pages store", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("loads a page into the editor when selected", async () => {
    const { client } = fakeClient();
    const store = createPagesStore(client);

    await store.refresh();
    await store.select("a");

    expect(store.title()).toBe("Alpha");
    expect(store.text()).toBe("alpha body");
    expect(store.saveState()).toBe("saved");
    expect(store.page()?.rev).toBe(3);
  });

  it("autosaves after the debounce with the expected revision", async () => {
    const { client, spy } = fakeClient();
    const store = createPagesStore(client);

    await store.refresh();
    await store.select("a");
    store.onDocChange('{"type":"doc","content":[]}', "edited body");
    expect(store.saveState()).toBe("dirty");

    await vi.advanceTimersByTimeAsync(600);

    expect(spy.pageSave).toHaveBeenCalledTimes(1);
    const [, expectedRev, docJson, markdown] = spy.pageSave.mock.calls[0] ?? [];
    expect(expectedRev).toBe(3);
    expect(markdown).toBe("edited body");
    expect(String(docJson)).toContain('"doc"');
    expect(store.saveState()).toBe("saved");
    expect(store.page()?.rev).toBe(4);
  });

  it("keeps unsaved text and reports a conflict without overwriting", async () => {
    const { client, spy, pages } = fakeClient();
    const store = createPagesStore(client);

    await store.refresh();
    await store.select("a");
    // Someone else saved first.
    const ahead = pages.get("a");
    if (ahead) ahead.rev = 9;

    store.onDocChange('{"type":"doc"}', "my local text");
    await vi.advanceTimersByTimeAsync(600);

    expect(store.saveState()).toBe("error");
    expect(store.error()?.code).toBe("conflict");
    expect(store.text()).toBe("my local text");
    expect(spy.pageSave).toHaveBeenCalledTimes(1);

    // Retry succeeds against the reloaded revision.
    await store.retry();
    expect(store.saveState()).toBe("saved");
    expect(store.error()).toBeNull();
    expect(pages.get("a")?.markdownCache).toBe("my local text");
  });

  it("flushes pending edits before switching pages", async () => {
    const { client, spy } = fakeClient();
    const store = createPagesStore(client);

    await store.refresh();
    await store.select("a");
    store.onDocChange('{"type":"doc"}', "saved on switch");

    await store.select("b");

    expect(spy.pageSave).toHaveBeenCalledTimes(1);
    expect(store.title()).toBe("Beta");
    expect(store.text()).toBe("beta body");
  });

  it("renames through the same debounce as body edits", async () => {
    const { client, spy } = fakeClient();
    const store = createPagesStore(client);

    await store.refresh();
    await store.select("a");
    store.onTitleInput("Renamed");
    await vi.advanceTimersByTimeAsync(600);

    expect(spy.pageRename).toHaveBeenCalledWith("a", "Renamed");
    expect(store.title()).toBe("Renamed");
  });

  it("creates a page under the selected one and selects it", async () => {
    const { client, spy } = fakeClient();
    const store = createPagesStore(client);

    await store.refresh();
    await store.select("a");
    const created = await store.createPage("a");

    expect(spy.pageCreate).toHaveBeenCalledWith("a", "Untitled");
    expect(created.parentId).toBe("a");
    expect(store.selectedId()).toBe(created.id);
  });

  it("clears the editor when the open page is deleted", async () => {
    const { client, spy } = fakeClient();
    const store = createPagesStore(client);

    await store.refresh();
    await store.select("a");
    await store.deletePage("a", "move_children_up");

    expect(spy.pageDelete).toHaveBeenCalledWith("a", "move_children_up");
    expect(store.selectedId()).toBeNull();
    expect(store.page()).toBeNull();
  });

  it("returns true from flush when the save succeeds", async () => {
    const { client } = fakeClient();
    const store = createPagesStore(client);

    await store.refresh();
    await store.select("a");
    store.onDocChange('{"type":"doc"}', "saved now");

    await expect(store.flush()).resolves.toBe(true);
    expect(store.saveState()).toBe("saved");
  });

  it("returns false from flush on failure so the caller can roll back", async () => {
    const { client, spy } = fakeClient();
    const store = createPagesStore(client);

    await store.refresh();
    await store.select("a");
    spy.pageSave.mockRejectedValueOnce({ code: "database", message: "disk full" });

    store.onDocChange('{"type":"doc"}', "text that will not save");
    const saved = await store.flush();

    expect(saved).toBe(false);
    expect(store.saveState()).toBe("error");
    expect(store.error()?.message).toContain("disk full");
    expect(store.text()).toBe("text that will not save");
  });

  it("moves a page and expands the destination", async () => {
    const { client, spy } = fakeClient();
    const store = createPagesStore(client);

    await store.refresh();
    await store.select("b");
    await store.movePage("b", "inside", "a");

    expect(spy.pageMove).toHaveBeenCalledWith("b", "inside", "a");
    expect(store.expanded().has("a")).toBe(true);
  });
});
