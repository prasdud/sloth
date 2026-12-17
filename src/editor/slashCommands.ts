import type { Editor } from "@tiptap/core";

export type SlashGroup = "text" | "block";

export interface SlashCommand {
  id: string;
  label: string;
  /** Markdown prefix or compact dimension cue shown in mono on the right. */
  shortcut: string;
  group: SlashGroup;
  keywords: string[];
  run: (editor: Editor) => void;
}

/** The slash menu offers structure only. It never generates prose. */
export const SLASH_COMMANDS: SlashCommand[] = [
  {
    id: "paragraph",
    label: "Text",
    shortcut: "",
    group: "text",
    keywords: ["text", "paragraph", "plain", "p"],
    run: (editor) => editor.chain().focus().setParagraph().run(),
  },
  {
    id: "h1",
    label: "Heading 1",
    shortcut: "#",
    group: "text",
    keywords: ["h1", "heading", "title", "#"],
    run: (editor) => editor.chain().focus().toggleHeading({ level: 1 }).run(),
  },
  {
    id: "h2",
    label: "Heading 2",
    shortcut: "##",
    group: "text",
    keywords: ["h2", "heading", "subtitle", "##"],
    run: (editor) => editor.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    id: "h3",
    label: "Heading 3",
    shortcut: "###",
    group: "text",
    keywords: ["h3", "heading", "###"],
    run: (editor) => editor.chain().focus().toggleHeading({ level: 3 }).run(),
  },
  {
    id: "bullet",
    label: "Bullet list",
    shortcut: "-",
    group: "block",
    keywords: ["bullet", "list", "unordered", "ul", "-"],
    run: (editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    id: "ordered",
    label: "Numbered list",
    shortcut: "1.",
    group: "block",
    keywords: ["number", "ordered", "list", "ol", "1."],
    run: (editor) => editor.chain().focus().toggleOrderedList().run(),
  },
  {
    id: "quote",
    label: "Quote",
    shortcut: ">",
    group: "block",
    keywords: ["quote", "blockquote", ">"],
    run: (editor) => editor.chain().focus().toggleBlockquote().run(),
  },
  {
    id: "code",
    label: "Code block",
    shortcut: "```",
    group: "block",
    keywords: ["code", "pre", "monospace", "```"],
    run: (editor) => editor.chain().focus().toggleCodeBlock().run(),
  },
  {
    id: "table",
    label: "Table",
    shortcut: "3×3",
    group: "block",
    keywords: ["table", "grid"],
    run: (editor) =>
      editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: "divider",
    label: "Divider",
    shortcut: "---",
    group: "block",
    keywords: ["divider", "rule", "horizontal", "hr", "---"],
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
