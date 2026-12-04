import { describe, expect, it } from "vitest";

import { markdownToDoc, type PmNode } from "./markdown";

const types = (doc: { content: PmNode[] }) => doc.content.map((node) => node.type);

describe("markdownToDoc", () => {
  it("returns an empty paragraph for empty input", () => {
    expect(markdownToDoc("   \n\n")).toEqual({
      type: "doc",
      content: [{ type: "paragraph" }],
    });
  });

  it("parses headings and clamps to the supported levels", () => {
    const doc = markdownToDoc("# One\n\n### Three\n\n##### Five");
    expect(types(doc)).toEqual(["heading", "heading", "heading"]);
    expect(doc.content.map((node) => node.attrs?.["level"])).toEqual([1, 3, 3]);
    expect(doc.content[0]?.content?.[0]?.text).toBe("One");
  });

  it("parses paragraphs and keeps line breaks", () => {
    const doc = markdownToDoc("first line\nsecond line\n\nnext paragraph");
    expect(types(doc)).toEqual(["paragraph", "paragraph"]);
    const inner = doc.content[0]?.content ?? [];
    expect(inner.map((node) => node.type)).toEqual(["text", "hardBreak", "text"]);
    expect(inner[2]?.text).toBe("second line");
  });

  it("parses bullet and ordered lists", () => {
    const doc = markdownToDoc("- alpha\n- beta\n\n1. one\n2. two");
    expect(types(doc)).toEqual(["bulletList", "orderedList"]);
    expect(doc.content[0]?.content?.length).toBe(2);
    expect(doc.content[1]?.content?.[1]?.content?.[0]?.content?.[0]?.text).toBe("two");
  });

  it("parses fenced code with a language", () => {
    const doc = markdownToDoc("```rust\nfn main() {}\n```");
    expect(types(doc)).toEqual(["codeBlock"]);
    expect(doc.content[0]?.attrs?.["language"]).toBe("rust");
    expect(doc.content[0]?.content?.[0]?.text).toBe("fn main() {}");
  });

  it("parses blockquotes and horizontal rules", () => {
    const doc = markdownToDoc("> quoted\n> again\n\n---");
    expect(types(doc)).toEqual(["blockquote", "horizontalRule"]);
    expect(doc.content[0]?.content?.[0]?.type).toBe("paragraph");
  });

  it("keeps unsupported inline syntax as literal text", () => {
    const doc = markdownToDoc("some **bold** and `code` and [link](https://x.test)");
    expect(doc.content[0]?.content?.[0]?.text).toBe(
      "some **bold** and `code` and [link](https://x.test)",
    );
  });

  it("never loses non-blank lines", () => {
    const source = "# Title\n\npara one\npara two\n\n- item\n\n```\ncode\n```\n\n> quote";
    const doc = markdownToDoc(source);
    const text = JSON.stringify(doc);
    for (const fragment of ["Title", "para one", "para two", "item", "code", "quote"]) {
      expect(text).toContain(fragment);
    }
  });
});
