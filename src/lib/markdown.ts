/**
 * Markdown → ProseMirror JSON for Phase 1.
 *
 * The editor surface in this phase is a plain Markdown textarea, so this module
 * exists to give imports and saves a structured `doc_json`. Phase 2 replaces it
 * with `@tiptap/markdown` against the real schema, including block IDs and
 * inline marks; until then, unsupported inline syntax is preserved as literal
 * text rather than being dropped.
 */

export interface DocJson {
  type: "doc";
  content: PmNode[];
}

export interface PmNode {
  type: string;
  attrs?: Record<string, string | number | boolean>;
  content?: PmNode[];
  text?: string;
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^\s{0,3}[-*+]\s+(.*)$/;
const ORDERED = /^\s{0,3}\d+[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const FENCE = /^\s{0,3}(```|~~~)\s*([A-Za-z0-9_+-]*)\s*$/;
const RULE = /^\s{0,3}([-*_])\1{2,}\s*$/;

export function markdownToDoc(markdown: string): DocJson {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const content: PmNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";

    if (line.trim() === "") {
      index += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1] ?? "```";
      const language = fence[2] ?? "";
      const body: string[] = [];
      index += 1;
      while (
        index < lines.length &&
        !(lines[index] ?? "").trimStart().startsWith(marker)
      ) {
        body.push(lines[index] ?? "");
        index += 1;
      }
      index += 1; // closing fence (or end of input)
      const text = body.join("\n");
      content.push({
        type: "codeBlock",
        ...(language ? { attrs: { language } } : {}),
        ...(text ? { content: [{ type: "text", text }] } : {}),
      });
      continue;
    }

    if (RULE.test(line)) {
      content.push({ type: "horizontalRule" });
      index += 1;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min(heading[1]?.length ?? 1, 3);
      content.push({
        type: "heading",
        attrs: { level },
        ...textContent(heading[2] ?? ""),
      });
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length) {
        const match = QUOTE.exec(lines[index] ?? "");
        if (!match) break;
        quoted.push(match[1] ?? "");
        index += 1;
      }
      content.push({
        type: "blockquote",
        content: paragraphNodes(quoted.join("\n")),
      });
      continue;
    }

    if (BULLET.test(line)) {
      const items: PmNode[] = [];
      while (index < lines.length) {
        const match = BULLET.exec(lines[index] ?? "");
        if (!match) break;
        items.push({ type: "listItem", content: paragraphNodes(match[1] ?? "") });
        index += 1;
      }
      content.push({ type: "bulletList", content: items });
      continue;
    }

    if (ORDERED.test(line)) {
      const items: PmNode[] = [];
      while (index < lines.length) {
        const match = ORDERED.exec(lines[index] ?? "");
        if (!match) break;
        items.push({ type: "listItem", content: paragraphNodes(match[1] ?? "") });
        index += 1;
      }
      content.push({ type: "orderedList", content: items });
      continue;
    }

    // Paragraph: consume until a blank line or the start of another block.
    const paragraph: string[] = [];
    while (index < lines.length) {
      const current = lines[index] ?? "";
      if (
        current.trim() === "" ||
        FENCE.test(current) ||
        RULE.test(current) ||
        HEADING.test(current) ||
        QUOTE.test(current) ||
        BULLET.test(current) ||
        ORDERED.test(current)
      ) {
        break;
      }
      paragraph.push(current);
      index += 1;
    }
    content.push({ type: "paragraph", ...textContent(paragraph.join("\n")) });
  }

  if (content.length === 0) {
    content.push({ type: "paragraph" });
  }

  return { type: "doc", content };
}

function textContent(text: string): { content?: PmNode[] } {
  const trimmed = text.replace(/\s+$/, "");
  if (trimmed === "") return {};

  const parts = trimmed.split("\n");
  const nodes: PmNode[] = [];
  parts.forEach((part, position) => {
    if (position > 0) nodes.push({ type: "hardBreak" });
    if (part !== "") nodes.push({ type: "text", text: part });
  });

  return nodes.length > 0 ? { content: nodes } : {};
}

function paragraphNodes(text: string): PmNode[] {
  return [{ type: "paragraph", ...textContent(text) }];
}
