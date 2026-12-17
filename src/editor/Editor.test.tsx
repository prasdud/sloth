import { render } from "solid-js/web";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Editor } from "./Editor";
import { markdownToDocJson } from "./schema";

describe("Editor drag handle", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mountEditor() {
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <Editor
          pageId="page-1"
          docJson={markdownToDocJson("First block\n\nSecond block")}
          readOnly={false}
          focusMode={false}
          reloadToken={0}
          commentAnchors={[]}
          activeCommentId={null}
          flagBlocks={{}}
          onChange={vi.fn()}
        />
      ),
      root,
    );
    const scroller = root.querySelector<HTMLElement>(".overflow-y-auto")!;
    const handle = root.querySelector<HTMLButtonElement>(".drag-handle")!;
    return { root, scroller, handle };
  }

  it("hides an active drag handle immediately when the editor scrolls", () => {
    const { scroller, handle } = mountEditor();

    handle.style.visibility = "";
    handle.style.pointerEvents = "auto";

    scroller.dispatchEvent(new Event("scroll"));

    expect(handle.style.visibility).toBe("hidden");
    expect(handle.style.pointerEvents).toBe("none");
  });

  it("hides an active drag handle when the window resizes", () => {
    const { handle } = mountEditor();

    handle.style.visibility = "";
    handle.style.pointerEvents = "auto";

    window.dispatchEvent(new Event("resize"));

    expect(handle.style.visibility).toBe("hidden");
    expect(handle.style.pointerEvents).toBe("none");
  });

  it("keeps the drag handle intact while actively dragging", () => {
    const { scroller, handle } = mountEditor();

    handle.style.visibility = "";
    handle.style.pointerEvents = "auto";
    handle.dataset["dragging"] = "true";

    scroller.dispatchEvent(new Event("scroll"));

    expect(handle.style.visibility).toBe("");
    expect(handle.style.pointerEvents).toBe("auto");
  });
});

describe("Editor auto-hiding scrollbar", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    vi.useRealTimers();
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mountScrollable() {
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <Editor
          pageId="page-1"
          docJson={markdownToDocJson("First block\n\nSecond block")}
          readOnly={false}
          focusMode={false}
          reloadToken={0}
          commentAnchors={[]}
          activeCommentId={null}
          flagBlocks={{}}
          onChange={vi.fn()}
        />
      ),
      root,
    );
    const scroller = root.querySelector<HTMLElement>(".editor-scroll")!;
    const scrollbar = root.querySelector<HTMLElement>("[data-editor-scrollbar]")!;
    Object.defineProperty(scroller, "clientHeight", { value: 400, configurable: true });
    Object.defineProperty(scroller, "scrollHeight", { value: 1200, configurable: true });
    Object.defineProperty(scrollbar, "clientHeight", { value: 388, configurable: true });
    return { scroller, scrollbar };
  }

  it("shows on scroll and fades out after 3 seconds of inactivity", () => {
    vi.useFakeTimers();
    const { scroller, scrollbar } = mountScrollable();

    expect(scrollbar.dataset["visible"]).toBe("false");

    scroller.scrollTop = 200;
    scroller.dispatchEvent(new Event("scroll"));
    expect(scrollbar.dataset["visible"]).toBe("true");
    expect(scrollbar.querySelector(".editor-scrollbar-thumb")).toBeTruthy();

    vi.advanceTimersByTime(2999);
    expect(scrollbar.dataset["visible"]).toBe("true");

    // A new scroll resets the 3s timer.
    scroller.scrollTop = 300;
    scroller.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(2999);
    expect(scrollbar.dataset["visible"]).toBe("true");

    vi.advanceTimersByTime(1);
    expect(scrollbar.dataset["visible"]).toBe("false");
  });

  it("stays visible while hovered and hides 3 seconds after pointer leaves", () => {
    vi.useFakeTimers();
    const { scroller, scrollbar } = mountScrollable();

    scroller.scrollTop = 100;
    scroller.dispatchEvent(new Event("scroll"));
    expect(scrollbar.dataset["visible"]).toBe("true");

    scrollbar.dispatchEvent(new MouseEvent("pointerenter", { bubbles: true }));
    vi.advanceTimersByTime(10000);
    expect(scrollbar.dataset["visible"]).toBe("true");

    scrollbar.dispatchEvent(new MouseEvent("pointerleave", { bubbles: true }));
    vi.advanceTimersByTime(2999);
    expect(scrollbar.dataset["visible"]).toBe("true");

    vi.advanceTimersByTime(1);
    expect(scrollbar.dataset["visible"]).toBe("false");
  });
});

describe("Editor slash menu", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    vi.unstubAllGlobals();
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mountWithSlash(text: string) {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const root = document.createElement("div");
    document.body.append(root);
    let api: { apply: (docJson: string) => void } | undefined;
    dispose = render(
      () => (
        <Editor
          pageId="page-1"
          docJson={markdownToDocJson(text)}
          readOnly={false}
          focusMode={false}
          reloadToken={0}
          commentAnchors={[]}
          activeCommentId={null}
          flagBlocks={{}}
          onReady={(readyApi) => {
            api = readyApi;
          }}
          onChange={vi.fn()}
        />
      ),
      root,
    );
    return { root, api };
  }

  function moveCaretAfterSlash(root: HTMLElement, text: string) {
    const prose = root.querySelector<HTMLElement>(".sloth-prose")!;
    prose.focus();
    const paragraph = prose.querySelector("p")!;
    const textNode = paragraph.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, text.length);
    range.collapse(true);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  }

  it("renders grouped options with Markdown shortcut cues instead of verbose hints", () => {
    const { root } = mountWithSlash("/");
    moveCaretAfterSlash(root, "/");

    const menu = root.querySelector<HTMLElement>(".slash-menu");
    expect(menu).toBeTruthy();

    const options = Array.from(
      menu!.querySelectorAll<HTMLButtonElement>(".slash-option"),
    );
    expect(options).toHaveLength(10);
    expect(options.every((option) => option.tabIndex === -1)).toBe(true);
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    expect(options[0]?.querySelector(".slash-option-shortcut")).toBeNull();
    expect(options[1]?.querySelector(".slash-option-shortcut")?.textContent).toBe("#");
    expect(options[9]?.querySelector(".slash-option-shortcut")?.textContent).toBe("---");
    expect(menu!.querySelectorAll('[role="separator"]')).toHaveLength(1);
  });

  it("shows a concise empty state and hides the separator when filtered to one group", () => {
    const { root, api } = mountWithSlash("/he");
    moveCaretAfterSlash(root, "/he");

    const menu = root.querySelector<HTMLElement>(".slash-menu")!;
    expect(menu.querySelectorAll(".slash-option")).toHaveLength(3);
    expect(menu.querySelectorAll('[role="separator"]')).toHaveLength(0);

    api?.apply(markdownToDocJson("/zzzz"));
    moveCaretAfterSlash(root, "/zzzz");
    expect(menu.querySelector(".slash-empty")?.textContent).toBe("No matching blocks");
  });
});
