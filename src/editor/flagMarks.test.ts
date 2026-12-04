import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";

import { ensureBlockIds } from "./blockId";
import { setFlagMarks } from "./flagMarks";
import { buildExtensions } from "./schema";

const FLAGGED = "0193a5c2-0000-7000-8000-0000000000aa";
const OTHER = "0193a5c2-0000-7000-8000-0000000000bb";

function makeEditor() {
  return new Editor({
    extensions: buildExtensions(),
    content: ensureBlockIds({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: FLAGGED },
          content: [{ type: "text", text: "the thesis" }],
        },
        {
          type: "paragraph",
          attrs: { blockId: OTHER },
          content: [{ type: "text", text: "something else" }],
        },
      ],
    } as Parameters<typeof ensureBlockIds>[0]),
  });
}

describe("refactor gutter flags", () => {
  it("marks only flagged blocks, with the role class", () => {
    const editor = makeEditor();
    setFlagMarks(editor, { [FLAGGED]: "core_thesis" });

    const marked = editor.view.dom.querySelectorAll(".has-flag");
    const role = editor.view.dom.querySelectorAll(".flag-core_thesis");

    expect(marked).toHaveLength(1);
    expect(role).toHaveLength(1);
    expect(marked[0]?.textContent).toContain("the thesis");
    editor.destroy();
  });

  it("clears the gutter when the role map empties", () => {
    const editor = makeEditor();
    setFlagMarks(editor, { [FLAGGED]: "tangent" });
    setFlagMarks(editor, {});

    expect(editor.view.dom.querySelectorAll(".has-flag")).toHaveLength(0);
    editor.destroy();
  });

  it("never changes the document", () => {
    const editor = makeEditor();
    const before = JSON.stringify(editor.getJSON());
    setFlagMarks(editor, { [FLAGGED]: "unverified", [OTHER]: "go_deeper" });
    const after = JSON.stringify(editor.getJSON());
    editor.destroy();

    expect(after).toBe(before);
  });
});
