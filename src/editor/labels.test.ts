import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";

import { ensureBlockIds } from "./blockId";
import { acceptLabel, editLabel, provisionalLabels, rejectLabel } from "./labels";
import { buildExtensions } from "./schema";

const LABEL = "0193a5c2-0000-7000-8000-0000000000aa";
const BODY = "0193a5c2-0000-7000-8000-0000000000bb";

function content() {
  return ensureBlockIds({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 2, blockId: LABEL, source: "ai", provisional: true },
        content: [{ type: "text", text: "Why this matters" }],
      },
      {
        type: "paragraph",
        attrs: { blockId: BODY },
        content: [{ type: "text", text: "body words" }],
      },
    ],
  } as Parameters<typeof ensureBlockIds>[0]);
}

function makeEditor() {
  return new Editor({ extensions: buildExtensions(), content: content() });
}

interface Json {
  content?: Array<{
    type: string;
    attrs?: Record<string, unknown>;
    content?: Array<{ text?: string }>;
  }>;
}

function json(editor: Editor): Json {
  return editor.getJSON() as Json;
}

describe("provisional labels", () => {
  it("lists only provisional AI headings", () => {
    const editor = makeEditor();
    const labels = provisionalLabels(JSON.stringify(editor.getJSON()));
    editor.destroy();

    expect(labels).toHaveLength(1);
    expect(labels[0]?.blockId).toBe(LABEL);
    expect(labels[0]?.text).toBe("Why this matters");
    expect(labels[0]?.level).toBe(2);
  });

  it("accepting keeps the words and clears the AI marking", () => {
    const editor = makeEditor();
    expect(acceptLabel(editor, LABEL)).toBe(true);

    const heading = json(editor).content?.[0];
    editor.destroy();

    expect(heading?.type).toBe("heading");
    expect(heading?.attrs?.["source"]).toBeNull();
    expect(heading?.attrs?.["provisional"]).toBeNull();
    expect(heading?.content?.[0]?.text).toBe("Why this matters");
  });

  it("rejecting deletes the heading and leaves the rest alone", () => {
    const editor = makeEditor();
    expect(rejectLabel(editor, LABEL)).toBe(true);

    const blocks = json(editor).content ?? [];
    editor.destroy();

    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.type).toBe("paragraph");
  });

  it("editing makes the label the user's text", () => {
    const editor = makeEditor();
    expect(editLabel(editor, LABEL, "My own heading")).toBe(true);

    const heading = json(editor).content?.[0];
    editor.destroy();

    expect(heading?.content?.[0]?.text).toBe("My own heading");
    expect(heading?.attrs?.["source"]).toBeNull();
    expect(heading?.attrs?.["provisional"]).toBeNull();
    expect(heading?.attrs?.["blockId"]).toBe(LABEL);
  });

  it("ignores empty edits and missing ids", () => {
    const editor = makeEditor();
    expect(editLabel(editor, LABEL, "   ")).toBe(false);
    expect(acceptLabel(editor, "missing")).toBe(false);
    expect(rejectLabel(editor, "missing")).toBe(false);
    editor.destroy();
  });

  it("accepting is undoable", () => {
    const editor = makeEditor();
    acceptLabel(editor, LABEL);
    editor.commands.undo();

    const heading = json(editor).content?.[0];
    editor.destroy();

    expect(heading?.attrs?.["provisional"]).toBe(true);
    expect(heading?.attrs?.["source"]).toBe("ai");
  });
});

describe("undo after apply", () => {
  it("restores the previous document when apply used one transaction", () => {
    const editor = makeEditor();
    const before = JSON.stringify(editor.getJSON());

    // This mirrors Editor.onReady().apply(): a single setContent transaction.
    editor.commands.setContent({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2, blockId: LABEL },
          content: [{ type: "text", text: "Reordered" }],
        },
        {
          type: "paragraph",
          attrs: { blockId: BODY },
          content: [{ type: "text", text: "body words" }],
        },
      ],
    });

    expect(JSON.stringify(editor.getJSON())).not.toBe(before);

    editor.commands.undo();
    const after = JSON.stringify(editor.getJSON());
    editor.destroy();

    expect(after).toBe(before);
  });
});
