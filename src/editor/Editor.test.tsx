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
