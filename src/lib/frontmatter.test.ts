import { describe, expect, it } from "vitest";

import { parseFrontmatter } from "./frontmatter";

describe("parseFrontmatter", () => {
  it("reads id and title and returns the body", () => {
    const source =
      '---\nid: abc-123\ntitle: "My Draft"\ncreated: 2026-12-04\n---\n\nHello there';
    expect(parseFrontmatter(source)).toEqual({
      id: "abc-123",
      title: "My Draft",
      body: "Hello there",
    });
  });

  it("passes through documents without frontmatter", () => {
    expect(parseFrontmatter("# Just markdown\n\ntext")).toEqual({
      body: "# Just markdown\n\ntext",
    });
  });

  it("treats an unterminated header as body text", () => {
    const source = "---\ntitle: broken\nno closing";
    expect(parseFrontmatter(source).body).toBe(source);
    expect(parseFrontmatter(source).title).toBeUndefined();
  });

  it("unescapes quoted values and ignores unknown keys", () => {
    const source = '---\ntitle: "a \\"quoted\\" title"\ntags: [x]\n---\nbody';
    expect(parseFrontmatter(source).title).toBe('a "quoted" title');
    expect(parseFrontmatter(source).body).toBe("body");
  });

  it("handles CRLF line endings", () => {
    const source = "---\r\ntitle: Windows\r\n---\r\nbody";
    expect(parseFrontmatter(source).title).toBe("Windows");
    expect(parseFrontmatter(source).body).toBe("body");
  });
});
