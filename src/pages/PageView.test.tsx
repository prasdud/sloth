import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DomainError } from "../lib/errors";
import type { Page } from "../lib/ipc";
import { PageView, type ActivePanel } from "./PageView";
import type { PagesStore, SaveState } from "./store";

vi.mock("../editor/Editor", () => ({
  Editor: (props: { pageId: string }) => {
    const element = document.createElement("div");
    element.dataset["editor"] = props.pageId;
    return element;
  },
}));

vi.mock("./HistoryPanel", () => ({
  HistoryPanel: (props: { onClose: () => void }) => {
    const element = document.createElement("aside");
    element.dataset["panel"] = "history";
    const close = document.createElement("button");
    close.textContent = "Close history";
    close.addEventListener("click", () => props.onClose());
    element.append(close);
    return element;
  },
}));

vi.mock("../ai/ReviewPanel", () => ({
  ReviewPanel: (props: { onClose: () => void }) => {
    const element = document.createElement("aside");
    element.dataset["panel"] = "review";
    const close = document.createElement("button");
    close.textContent = "Close review";
    close.addEventListener("click", () => props.onClose());
    element.append(close);
    return element;
  },
}));

vi.mock("../ai/RefactorPanel", () => ({
  RefactorPanel: (props: { onClose: () => void }) => {
    const element = document.createElement("aside");
    element.dataset["panel"] = "refactor";
    const close = document.createElement("button");
    close.textContent = "Close refactor";
    close.addEventListener("click", () => props.onClose());
    element.append(close);
    return element;
  },
}));

const DOC = JSON.stringify({
  type: "doc",
  content: [
    {
      type: "paragraph",
      attrs: { blockId: "0193a5c2-0000-7000-8000-00000000000a" },
      content: [{ type: "text", text: "First sentence. Second sentence." }],
    },
    {
      type: "paragraph",
      attrs: { blockId: "0193a5c2-0000-7000-8000-00000000000b" },
      content: [{ type: "text", text: "Another paragraph." }],
    },
  ],
});

class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  readonly observe = vi.fn();
  readonly unobserve = vi.fn();
  readonly disconnect = vi.fn();
  private readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    MockResizeObserver.instances.push(this);
  }

  trigger(width: number) {
    this.callback(
      [{ contentRect: { width, height: 600 } } as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }
}

function makeStore() {
  const [title, setTitle] = createSignal("Draft");
  const [page, setPage] = createSignal<Page | null>({
    id: "page-1",
    parentId: null,
    position: "V",
    title: "Draft",
    createdAt: "2026-12-04T00:00:00Z",
    updatedAt: "2026-12-04T00:00:00Z",
    deletedAt: null,
    docJson: DOC,
    markdownCache: "",
    rev: 1,
  });
  const [saveState, setSaveState] = createSignal<SaveState>("saved");
  const [error, setError] = createSignal<DomainError | null>(null);
  const [reloadToken, setReloadToken] = createSignal(0);
  const flush = vi.fn(async () => true);
  const retry = vi.fn(async () => {});
  const reload = vi.fn(async () => {});
  const store = {
    title,
    page,
    docJson: () => page()?.docJson ?? "",
    saveState,
    error,
    reloadToken,
    onTitleInput: (value: string) => setTitle(value),
    flush,
    retry,
    reload,
    onDocChange: vi.fn(),
  } as unknown as PagesStore;

  return {
    store,
    setTitle,
    setPage,
    setSaveState,
    setError,
    setReloadToken,
    flush,
    retry,
    reload,
  };
}

describe("PageView shell", () => {
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    MockResizeObserver.instances = [];
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  function mount(options?: { readOnly?: boolean; initialPanel?: ActivePanel | null }) {
    const state = makeStore();
    const [activePanel, setActivePanel] = createSignal<ActivePanel | null>(
      options?.initialPanel ?? null,
    );
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <PageView
          store={state.store}
          readOnly={options?.readOnly ?? false}
          keyRevision={1}
          activePanel={activePanel()}
          onClosePanel={() => setActivePanel(null)}
        />
      ),
      root,
    );
    const observer = MockResizeObserver.instances.at(-1);
    return { root, state, observer, setActivePanel };
  }

  it("gives the page title full header width without action buttons and switches panels cleanly", async () => {
    const { root, observer, setActivePanel } = mount();
    observer?.trigger(1000);

    const header = root.querySelector("header")!;
    expect(header.querySelectorAll("button")).toHaveLength(0);
    const titleInput = header.querySelector<HTMLInputElement>(
      'input[aria-label="Page title"]',
    )!;
    expect(titleInput.className).toContain("w-full");
    expect(titleInput.className).toContain("font-bold");

    setActivePanel("review");
    await vi.waitFor(() => {
      expect(root.querySelector('[data-panel="review"]')).toBeTruthy();
    });

    setActivePanel("history");
    await vi.waitFor(() => {
      expect(root.querySelector('[data-panel="history"]')).toBeTruthy();
      expect(root.querySelector('[data-panel="review"]')).toBeNull();
    });

    setActivePanel("refactor");
    await vi.waitFor(() => {
      expect(root.querySelector('[data-panel="refactor"]')).toBeTruthy();
      expect(root.querySelector('[data-panel="history"]')).toBeNull();
    });

    setActivePanel(null);
    await vi.waitFor(() => {
      expect(root.querySelector("[data-panel]")).toBeNull();
    });

    setActivePanel("history");
    await vi.waitFor(() => {
      expect(root.querySelector('[data-panel="history"]')).toBeTruthy();
    });
    const close = Array.from(root.querySelectorAll("button")).find(
      (button) => button.textContent === "Close history",
    );
    close?.click();
    await vi.waitFor(() => {
      expect(root.querySelector('[data-panel="history"]')).toBeNull();
    });
  });

  it("renders the panel inline in wide mode and as an overlay drawer in compact mode", async () => {
    const { root, observer, setActivePanel } = mount();
    expect(observer).toBeTruthy();
    observer?.trigger(900);

    setActivePanel("history");
    await vi.waitFor(() => {
      expect(root.querySelector('[data-panel="history"]')).toBeTruthy();
    });
    let frame = root.querySelector('[data-panel="history"]')?.parentElement;
    expect(frame?.classList.contains("panel-enter")).toBe(true);
    expect(frame?.classList.contains("relative")).toBe(true);
    expect(frame?.classList.contains("absolute")).toBe(false);

    observer?.trigger(600);
    await vi.waitFor(() => {
      frame = root.querySelector('[data-panel="history"]')?.parentElement;
      expect(frame?.classList.contains("absolute")).toBe(true);
    });
    expect(frame?.className).toContain("w-[min(22rem,90%)]");
    expect(frame?.classList.contains("shadow-2xl")).toBe(true);
    expect(frame?.classList.contains("z-20")).toBe(true);

    observer?.trigger(900);
    await vi.waitFor(() => {
      frame = root.querySelector('[data-panel="history"]')?.parentElement;
      expect(frame?.classList.contains("relative")).toBe(true);
      expect(frame?.classList.contains("absolute")).toBe(false);
    });
  });

  it("shows today's error in full without truncating and removes the autosave footer", async () => {
    const { root, state, observer } = mount();
    observer?.trigger(900);
    const message =
      "The library could not be written because another process is holding the database.";
    state.setError({ code: "io", message });

    await vi.waitFor(() => {
      expect(root.textContent).toContain(message);
    });
    const paragraph = Array.from(root.querySelectorAll("p")).find(
      (element) => element.textContent === message,
    );
    expect(paragraph?.classList.contains("break-words")).toBe(true);
    expect(paragraph?.classList.contains("truncate")).toBe(false);
    expect(root.textContent).not.toContain("500 ms");
    expect(root.textContent).not.toContain("autosaves after");
  });

  it("renders the icon-only save status badge in the bottom-right corner", async () => {
    const { root, state, observer } = mount();
    observer?.trigger(900);

    const badges = Array.from(root.querySelectorAll<HTMLElement>("[data-save-corner]"));
    expect(badges).toHaveLength(1);
    const badge = badges[0]!;
    expect(badge.dataset["saveCorner"]).toBe("bottom-right");
    expect(badge.textContent?.trim()).toBe("");
    expect(badge.dataset["saveState"]).toBe("saved");
    expect(badge.getAttribute("aria-label")).toBe("Saved");

    state.setSaveState("dirty");
    await vi.waitFor(() => {
      expect(badge.dataset["saveState"]).toBe("dirty");
      expect(badge.getAttribute("aria-label")).toBe("Unsaved changes");
    });

    state.setSaveState("saving");
    await vi.waitFor(() => {
      expect(badge.dataset["saveState"]).toBe("saving");
      expect(badge.getAttribute("aria-label")).toBe("Saving…");
    });
  });

  it("keeps read-only mode visible and disables the title input", async () => {
    const { root, observer } = mount({ readOnly: true });
    observer?.trigger(900);
    const input = root.querySelector<HTMLInputElement>('input[aria-label="Page title"]');
    expect(input?.disabled).toBe(true);
    expect(root.textContent).toContain("Recovery mode");
  });
});
