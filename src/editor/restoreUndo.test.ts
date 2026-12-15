import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";

import { buildExtensions } from "./schema";

const BLOCK = "0193a5c2-0000-7000-8000-0000000000bb";

function docWithText(text: string) {
  return {
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { blockId: BLOCK },
        content: [{ type: "text", text }],
      },
    ],
  };
}

describe("version restore undo", () => {
  it("lets a restore be undone and reports the undo as a change", () => {
    const updates: string[] = [];
    const editor = new Editor({
      extensions: buildExtensions(),
      content: docWithText("before restore"),
      onUpdate: ({ editor: current }) => {
        updates.push(current.getText());
      },
    });

    // Mirrors Editor.tsx's reloadToken effect: restoring replaces the document
    // without emitting an update so the already-saved state is not re-saved.
    editor.commands.setContent(docWithText("restored version"), {
      emitUpdate: false,
    });
    expect(editor.getText()).toBe("restored version");
    expect(updates).toEqual([]);

    // ⌘Z returns the pre-restore content, and the update event lets autosave
    // persist it as the next revision.
    editor.commands.undo();
    const text = editor.getText();
    editor.destroy();

    expect(text).toBe("before restore");
    expect(updates).toEqual(["before restore"]);
  });
});
