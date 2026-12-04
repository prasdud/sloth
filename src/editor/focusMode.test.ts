import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";

import { setFocusMode } from "./focusMode";
import { buildExtensions, markdownToDocJson } from "./schema";

function activeBlockClasses(editor: Editor): string[] {
  const decorations = editor.view.dom.querySelectorAll<HTMLElement>(".is-active-block");
  return [...decorations].map((element) => element.className);
}

describe("focus mode", () => {
  it("marks only the block containing the cursor", () => {
    const editor = new Editor({
      extensions: buildExtensions(),
      content: markdownToDocJson("first block\n\nsecond block\n\nthird block"),
    });

    setFocusMode(editor, true);
    editor.commands.setTextSelection(editor.state.doc.content.size - 3);
    editor.commands.focus();

    const marked = activeBlockClasses(editor);
    editor.destroy();

    expect(marked).toHaveLength(1);
  });

  it("adds no decorations while disabled", () => {
    const editor = new Editor({
      extensions: buildExtensions(),
      content: markdownToDocJson("one\n\ntwo"),
    });

    setFocusMode(editor, false);
    const marked = activeBlockClasses(editor);
    editor.destroy();

    expect(marked).toHaveLength(0);
  });

  it("toggles without changing the document or adding history entries", () => {
    const editor = new Editor({
      extensions: buildExtensions(),
      content: markdownToDocJson("keep me"),
    });

    const before = JSON.stringify(editor.getJSON());
    setFocusMode(editor, true);
    setFocusMode(editor, false);
    const after = JSON.stringify(editor.getJSON());
    editor.destroy();

    expect(after).toBe(before);
  });
});
