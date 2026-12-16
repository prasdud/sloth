import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";

import { commentHighlightsKey, setCommentHighlights } from "./commentHighlights";
import { buildExtensions } from "./schema";

const BLOCK_ID = "0193a5c2-0000-7000-8000-00000000000b";

function makeEditor(): Editor {
  return new Editor({
    extensions: buildExtensions(),
    content: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: BLOCK_ID },
          content: [{ type: "text", text: "First sentence. Second sentence." }],
        },
      ],
    },
  });
}

describe("comment highlight decorations", () => {
  let editor: Editor | undefined;

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
  });

  it("decorates exactly the quoted span, not the whole block", () => {
    editor = makeEditor();
    setCommentHighlights(editor, [
      {
        id: "c1",
        blockId: BLOCK_ID,
        quote: "Second sentence.",
        prefix: "First sentence. ",
        suffix: "",
      },
    ]);

    const spans = editor.view.dom.querySelectorAll(".has-comment");
    expect(spans).toHaveLength(1);
    expect(spans[0]?.textContent).toBe("Second sentence.");
  });

  it("renders multiple comments independently and marks the active one", () => {
    editor = makeEditor();
    setCommentHighlights(
      editor,
      [
        {
          id: "c1",
          blockId: BLOCK_ID,
          quote: "First sentence.",
          prefix: "",
          suffix: " Second",
        },
        {
          id: "c2",
          blockId: BLOCK_ID,
          quote: "Second sentence.",
          prefix: "First sentence. ",
          suffix: "",
        },
      ],
      "c2",
    );

    const spans = [...editor.view.dom.querySelectorAll(".has-comment")];
    expect(spans.map((span) => span.textContent)).toEqual([
      "First sentence.",
      "Second sentence.",
    ]);
    expect(spans[1]?.classList.contains("is-active-comment")).toBe(true);
    expect(spans[0]?.classList.contains("is-active-comment")).toBe(false);
  });

  it("does not highlight the block when the quote is missing", () => {
    editor = makeEditor();
    setCommentHighlights(editor, [
      {
        id: "c1",
        blockId: BLOCK_ID,
        quote: "gone",
        prefix: "",
        suffix: "",
      },
    ]);

    expect(editor.view.dom.querySelectorAll(".has-comment")).toHaveLength(0);
    const json = JSON.stringify(editor.getJSON());
    expect(json).not.toContain("has-comment");
  });

  it("ignores malformed or legacy meta payloads instead of crashing", () => {
    editor = makeEditor();
    expect(() =>
      editor!.view.dispatch(
        editor!.state.tr.setMeta(commentHighlightsKey, ["legacy-block-id"]),
      ),
    ).not.toThrow();
    expect(() =>
      editor!.view.dispatch(
        editor!.state.tr.setMeta(commentHighlightsKey, { comments: "bad" }),
      ),
    ).not.toThrow();
    expect(editor.view.dom.querySelectorAll(".has-comment")).toHaveLength(0);
  });

  it("highlights the whole block for an empty quote", () => {
    editor = makeEditor();
    setCommentHighlights(editor, [
      { id: "c1", blockId: BLOCK_ID, quote: "", prefix: "", suffix: "" },
    ]);

    const blocks = editor.view.dom.querySelectorAll(".has-comment");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.textContent).toBe("First sentence. Second sentence.");
  });
});
