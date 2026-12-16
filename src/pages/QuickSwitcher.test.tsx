import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import type { PageSummary, SearchHit } from "../lib/ipc";
import { QuickSwitcher } from "./QuickSwitcher";
import type { PagesStore } from "./store";

function page(overrides: Partial<PageSummary> = {}): PageSummary {
  return {
    id: "p1",
    parentId: null,
    position: "a",
    title: "First page",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-10T00:00:00Z",
    deletedAt: null,
    ...overrides,
  };
}

function makeStore(
  pages: PageSummary[] = [],
  search: (query: string, limit?: number) => Promise<SearchHit[]> = async () => [],
) {
  const select = vi.fn(async () => {});
  const store = {
    pages: () => pages,
    search: vi.fn(search),
    select,
  } as unknown as PagesStore;
  return { store, select, search: vi.mocked(store.search) };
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

describe("QuickSwitcher", () => {
  let dispose: (() => void) | undefined;
  let scrollIntoView: ReturnType<
    typeof vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>
  >;

  beforeEach(() => {
    scrollIntoView = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mount(store: PagesStore, onClose = () => {}) {
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(() => <QuickSwitcher store={store} onClose={onClose} />, root);
    return root;
  }

  function type(root: ParentNode, value: string) {
    const input = root.querySelector("input") as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return input;
  }

  it("uses the shared Modal, autofocuses the input, and exposes combobox state", () => {
    const { store } = makeStore([
      page({ id: "p1", title: "Older", updatedAt: "2026-12-01T00:00:00Z" }),
      page({ id: "p2", title: "Newer", updatedAt: "2026-12-10T00:00:00Z" }),
    ]);
    const root = mount(store);

    expect(root.querySelector('[role="dialog"]')?.getAttribute("aria-modal")).toBe(
      "true",
    );
    const input = root.querySelector("input") as HTMLInputElement;
    expect(input.hasAttribute("data-autofocus")).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("role")).toBe("combobox");
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(input.getAttribute("aria-controls")).toBe("quick-switcher-results");
    expect(input.getAttribute("aria-activedescendant")).toBe("quick-switcher-option-0");

    expect(root.textContent).toContain("Recent pages");
    const options = root.querySelectorAll('[role="option"]');
    expect(options).toHaveLength(2);
    expect(options[0]?.id).toBe("quick-switcher-option-0");
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    expect(options[0]?.textContent).toContain("Newer");
  });

  it("uses the same highlighted index for hover and keyboard, and scrolls on arrows", () => {
    const { store } = makeStore([
      page({ id: "p1", title: "First", updatedAt: "2026-12-10T00:00:00Z" }),
      page({ id: "p2", title: "Second", updatedAt: "2026-12-09T00:00:00Z" }),
      page({ id: "p3", title: "Third", updatedAt: "2026-12-08T00:00:00Z" }),
    ]);
    const root = mount(store);
    const input = root.querySelector("input") as HTMLInputElement;
    const options = root.querySelectorAll('[role="option"]');

    options[2]?.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
    expect(input.getAttribute("aria-activedescendant")).toBe("quick-switcher-option-2");
    expect(options[2]?.getAttribute("aria-selected")).toBe("true");

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(input.getAttribute("aria-activedescendant")).toBe("quick-switcher-option-1");
    expect(scrollIntoView.mock.contexts[scrollIntoView.mock.contexts.length - 1]).toBe(
      options[1],
    );
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: "nearest" });
  });

  it("shows a distinct searching state and then error Notice instead of No matches", async () => {
    const pending = deferred<SearchHit[]>();
    const { store, search } = makeStore([], () => pending.promise);
    const root = mount(store);

    type(root, "draft");
    expect(root.textContent).toContain("Searching…");
    expect(root.textContent).not.toContain("No matches.");

    await vi.waitFor(() => expect(search).toHaveBeenCalledWith("draft", 20));
    pending.reject(new Error("index unavailable"));
    await vi.waitFor(() => expect(root.textContent).toContain("Search failed."));
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      "index unavailable",
    );
    expect(root.textContent).not.toContain("No matches.");
  });

  it("shows search results with a section label and chooses on Enter", async () => {
    const result: SearchHit = {
      pageId: "p2",
      title: "Draft notes",
      excerpt: "A matching excerpt",
    };
    const { store, select } = makeStore([], async () => [result]);
    const onClose = vi.fn();
    const root = mount(store, onClose);

    const input = type(root, "draft");
    await vi.waitFor(() => expect(root.textContent).toContain("Matching pages"));
    expect(root.textContent).toContain("Draft notes");
    expect(root.textContent).toContain("A matching excerpt");

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(select).toHaveBeenCalledWith("p2");
  });

  it("keeps IME composition from choosing or closing", () => {
    const { store, select } = makeStore([page({ id: "p1", title: "First" })]);
    const onClose = vi.fn();
    const root = mount(store, onClose);
    const input = root.querySelector("input") as HTMLInputElement;

    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }),
    );
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }),
    );
    expect(select).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Escape through Modal", () => {
    const { store } = makeStore([page()]);
    const onClose = vi.fn();
    const root = mount(store, onClose);
    const input = root.querySelector("input") as HTMLInputElement;

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
