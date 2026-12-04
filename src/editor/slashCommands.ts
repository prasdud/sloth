import type { Editor } from "@tiptap/core";

export interface SlashCommand {
  id: string;
  label: string;
  hint: string;
  keywords: string[];
  run: (editor: Editor) => void;
}

/** The slash menu offers structure only. It never generates prose. */
export const SLASH_COMMANDS: SlashCommand[] = [
  {
    id: "paragraph",
    label: "Text",
    hint: "Plain paragraph",
    keywords: ["text", "paragraph", "p"],
    run: (editor) => editor.chain().focus().setParagraph().run(),
  },
  {
    id: "h1",
    label: "Heading 1",
    hint: "Section title",
    keywords: ["h1", "heading", "title"],
    run: (editor) => editor.chain().focus().toggleHeading({ level: 1 }).run(),
  },
  {
    id: "h2",
    label: "Heading 2",
    hint: "Subsection",
    keywords: ["h2", "heading", "subtitle"],
    run: (editor) => editor.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    id: "h3",
    label: "Heading 3",
    hint: "Small heading",
    keywords: ["h3", "heading"],
    run: (editor) => editor.chain().focus().toggleHeading({ level: 3 }).run(),
  },
  {
    id: "bullet",
    label: "Bullet list",
    hint: "Unordered list",
    keywords: ["bullet", "list", "ul", "-"],
    run: (editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    id: "ordered",
    label: "Numbered list",
    hint: "Ordered list",
    keywords: ["number", "ordered", "list", "ol", "1."],
    run: (editor) => editor.chain().focus().toggleOrderedList().run(),
  },
  {
    id: "quote",
    label: "Quote",
    hint: "Blockquote",
    keywords: ["quote", "blockquote", ">"],
    run: (editor) => editor.chain().focus().toggleBlockquote().run(),
  },
  {
    id: "code",
    label: "Code block",
    hint: "Monospaced block",
    keywords: ["code", "pre", "```"],
    run: (editor) => editor.chain().focus().toggleCodeBlock().run(),
  },
  {
    id: "table",
    label: "Table",
    hint: "3 × 3 with a header row",
    keywords: ["table", "grid"],
    run: (editor) =>
      editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: "divider",
    label: "Divider",
    hint: "Horizontal rule",
    keywords: ["divider", "rule", "hr", "---"],
    run: (editor) => editor.chain().focus().setHorizontalRule().run(),
  },
];

export function filterCommands(query: string): SlashCommand[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return SLASH_COMMANDS;

  return SLASH_COMMANDS.filter(
    (command) =>
      command.label.toLowerCase().includes(needle) ||
      command.keywords.some((keyword) => keyword.includes(needle)),
  );
}
