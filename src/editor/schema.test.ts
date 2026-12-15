import { Editor, type Content } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { describe, expect, it } from "vitest";

import { ensureBlockIds } from "./blockId";
import { buildExtensions, markdownToDocJson } from "./schema";
import { isUuidV7 } from "./uuid";

function makeEditor(content: unknown, contentType: "json" | "markdown" = "json") {
  let counter = 0;
  const generateId = () => makeId(counter++);
  let parsed = content;
  if (contentType === "json" && typeof content === "string") {
    parsed = JSON.parse(content);
  }
  const normalised =
    contentType === "json" && typeof parsed === "object" && parsed !== null
      ? ensureBlockIds(parsed as Parameters<typeof ensureBlockIds>[0], generateId)
      : parsed;

  const editor = new Editor({
    extensions: buildExtensions({ generateId }),
    content: normalised as Content,
    contentType,
  });
  return editor;
}

function makeId(offset: number): string {
  const timestamp = (1_700_000_000_000 + offset).toString(16).padStart(12, "0");
  const random = offset.toString(16).padStart(18, "0");
  return `${timestamp.slice(0, 8)}-${timestamp.slice(8, 12)}-7${random.slice(0, 3)}-8${random.slice(3, 6)}-${random.slice(6, 18)}`;
}

interface BlockNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: BlockNode[];
  text?: string;
  marks?: Array<{ type: string }>;
}

function walk(node: BlockNode, visit: (node: BlockNode) => void) {
  visit(node);
  for (const child of node.content ?? []) walk(child, visit);
}

function stripIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripIds);
  if (typeof value !== "object" || value === null) return value;

  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === "blockId") continue;
    result[key] = stripIds(entry);
  }
  return result;
}

const CORPUS: Array<{ name: string; markdown: string; contains: string[] }> = [
  {
    name: "headings and paragraphs",
    markdown:
      "# Title\n\nA paragraph with **bold**, *italic*, `code`, and [a link](https://example.com).\n\n## Section\n\nMore prose.",
    contains: [
      "# Title",
      "## Section",
      "**bold**",
      "*italic*",
      "`code`",
      "[a link](https://example.com)",
    ],
  },
  {
    name: "lists",
    markdown: "- one\n- two\n  - nested\n\n1. first\n2. second",
    contains: ["- one", "- two", "1. first", "2. second"],
  },
  {
    name: "quote, code, rule",
    markdown: "> quoted line\n\n```rust\nfn main() {}\n```\n\n---",
    contains: ["> quoted line", "```rust", "fn main() {}", "---"],
  },
  {
    name: "strikethrough and hard break",
    markdown: "~~gone~~ kept\nsecond line",
    contains: ["~~gone~~", "second line"],
  },
];

describe("editor schema", () => {
  it("round-trips the Markdown corpus through the schema", () => {
    for (const sample of CORPUS) {
      const once = makeEditor(sample.markdown, "markdown");
      const markdown = once.getMarkdown();
      const json = once.getJSON();
      once.destroy();

      for (const fragment of sample.contains) {
        expect(
          markdown,
          `${sample.name}: expected ${fragment} in\n${markdown}`,
        ).toContain(fragment);
      }

      const twice = makeEditor(markdown, "markdown");
      const reparsed = twice.getJSON();
      twice.destroy();

      expect(
        stripIds(reparsed),
        `${sample.name}: second pass changed the document`,
      ).toEqual(stripIds(json));
    }
  });

  it("parses imported Markdown into the same schema", () => {
    const docJson = JSON.parse(markdownToDocJson("# Imported\n\nbody text")) as BlockNode;
    const types = (docJson.content ?? []).map((node) => node.type);
    expect(types).toEqual(["heading", "paragraph"]);
  });

  it("assigns a unique UUIDv7 to every block", () => {
    const editor = makeEditor(
      JSON.parse(markdownToDocJson("# One\n\ntwo\n\n- three\n- four")),
    );
    const ids: string[] = [];

    walk(editor.getJSON() as BlockNode, (node) => {
      if (node.type === "doc" || node.type === "text" || node.type === "hardBreak")
        return;
      const blockId = node.attrs?.["blockId"];
      expect(
        isUuidV7(blockId),
        `${node.type} has no valid blockId: ${String(blockId)}`,
      ).toBe(true);
      ids.push(blockId as string);
    });

    editor.destroy();
    expect(ids.length).toBeGreaterThan(3);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps existing block ids across load and edit", () => {
    const editor = makeEditor({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: "0193a5c2-0000-7000-8000-000000000001" },
          content: [{ type: "text", text: "kept" }],
        },
      ],
    });

    editor.commands.insertContentAt(editor.state.doc.content.size, " more");
    const first = (editor.getJSON() as BlockNode).content?.[0];
    expect(first?.attrs?.["blockId"]).toBe("0193a5c2-0000-7000-8000-000000000001");
    editor.destroy();
  });

  it("re-ids duplicated blocks so ids stay unique", () => {
    const shared = "0193a5c2-0000-7000-8000-000000000002";
    const editor = makeEditor({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: shared },
          content: [{ type: "text", text: "one" }],
        },
        {
          type: "paragraph",
          attrs: { blockId: shared },
          content: [{ type: "text", text: "two" }],
        },
      ],
    });

    const ids = ((editor.getJSON() as BlockNode).content ?? []).map(
      (node) => node.attrs?.["blockId"],
    );
    editor.destroy();

    expect(ids[0]).toBe(shared);
    expect(ids[1]).not.toBe(shared);
    expect(isUuidV7(ids[1]), `second id was ${String(ids[1])}`).toBe(true);
  });

  it("supports at least 200 undo steps", () => {
    const editor = makeEditor(JSON.parse(markdownToDocJson("0")));

    for (let i = 0; i < 205; i += 1) {
      const position = editor.state.doc.content.size - 1;
      const transaction = editor.state.tr.insertText("x", position);
      editor.view.dispatch(closeHistory(transaction));
    }
    expect(editor.getText()).toBe(`0${"x".repeat(205)}`);

    for (let i = 0; i < 200; i += 1) {
      editor.commands.undo();
    }
    const text = editor.getText();
    editor.destroy();

    expect(text).toBe(`0${"x".repeat(5)}`);
  });

  it("assigns ids to blocks created by a split", () => {
    const editor = makeEditor(JSON.parse(markdownToDocJson("hello world")));
    editor.commands.setTextSelection(6);
    editor.commands.splitBlock();

    const blocks = (editor.getJSON() as BlockNode).content ?? [];
    expect(blocks.length).toBe(2);
    const ids = blocks.map((node) => node.attrs?.["blockId"]);
    expect(isUuidV7(ids[0]), `first id was ${String(ids[0])}`).toBe(true);
    expect(isUuidV7(ids[1]), `second id was ${String(ids[1])}`).toBe(true);
    expect(ids[0]).not.toBe(ids[1]);
    editor.destroy();
  });
});
