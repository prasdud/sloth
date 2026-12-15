import { Editor } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

import { BlockId, ensureBlockIds } from "./blockId";
import { CommentHighlights } from "./commentHighlights";
import { FlagMarks } from "./flagMarks";
import { LabelSource } from "./labelSource";
import { FocusMode } from "./focusMode";

export interface ExtensionOptions {
  generateId?: () => string;
}

/**
 * The document schema. Block nodes are the ones listed in design §4; headings
 * stop at level 3 and inline marks are bold, italic, strike, code, and link.
 */
export function buildExtensions(options: ExtensionOptions = {}) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true },
      undoRedo: { depth: 200 },
    }),
    TableKit.configure({ table: { resizable: false } }),
    Placeholder.configure({ placeholder: "Start dumping your thoughts…" }),
    Markdown.configure({ indentation: { style: "space", size: 2 } }),
    BlockId.configure(options.generateId ? { generate: options.generateId } : {}),
    FocusMode,
    CommentHighlights,
    LabelSource,
    FlagMarks,
  ];
}

/** Parses Markdown into ProseMirror JSON using the same schema as the editor. */
export function markdownToDocJson(markdown: string): string {
  const editor = new Editor({
    extensions: buildExtensions(),
    content: markdown,
    contentType: "markdown",
  });

  try {
    return JSON.stringify(ensureBlockIds(editor.getJSON() as { type: string }));
  } finally {
    editor.destroy();
  }
}

export function serializeMarkdown(editor: Editor): string {
  try {
    return editor.getMarkdown();
  } catch {
    // Never drop the user's words because a serializer hit an edge case.
    return editor.getText();
  }
}
