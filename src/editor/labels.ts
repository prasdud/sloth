import type { Editor } from "@tiptap/core";
import type { Node as PmNodeModel } from "@tiptap/pm/model";

/**
 * AI labels are headings carrying `source: "ai"` and `provisional: true`.
 * Accepting clears those attributes without touching the words; rejecting
 * deletes the heading; editing replaces the text and clears the attributes,
 * because the words are then the user's.
 */

export interface ProvisionalLabel {
  blockId: string;
  text: string;
  level: number;
}

interface PmNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: PmNode[];
  text?: string;
}

/** Labels still awaiting a decision, in document order. */
export function provisionalLabels(docJson: string): ProvisionalLabel[] {
  let doc: PmNode;
  try {
    doc = JSON.parse(docJson) as PmNode;
  } catch {
    return [];
  }

  const labels: ProvisionalLabel[] = [];
  const visit = (node: PmNode) => {
    const blockId = node.attrs?.["blockId"];
    const isProvisional =
      node.type === "heading" &&
      node.attrs?.["source"] === "ai" &&
      node.attrs?.["provisional"] === true;

    if (isProvisional && typeof blockId === "string") {
      labels.push({
        blockId,
        text: textOf(node),
        level:
          typeof node.attrs?.["level"] === "number" ? (node.attrs["level"] as number) : 2,
      });
    }

    for (const child of node.content ?? []) visit(child);
  };

  visit(doc);
  return labels;
}

function textOf(node: PmNode): string {
  if (typeof node.text === "string") return node.text;
  return (node.content ?? []).map(textOf).join("");
}

type LabelTarget = { pos: number; node: PmNodeModel };

function findLabel(editor: Editor, blockId: string): LabelTarget | null {
  const targets: LabelTarget[] = [];

  editor.state.doc.descendants((node, pos) => {
    if (targets.length > 0) return false;
    if (node.type.name === "heading" && node.attrs["blockId"] === blockId) {
      targets.push({ pos, node });
      return false;
    }
    return true;
  });

  return targets[0] ?? null;
}

/** Keeps the words, drops the "AI made this" marking. */
export function acceptLabel(editor: Editor, blockId: string): boolean {
  const target = findLabel(editor, blockId);
  if (!target) return false;

  return editor
    .chain()
    .command(({ tr }) => {
      tr.setNodeMarkup(target.pos, undefined, {
        ...target.node.attrs,
        source: null,
        provisional: null,
      });
      return true;
    })
    .run();
}

/** Deletes the label; the user rejected the structure it proposed. */
export function rejectLabel(editor: Editor, blockId: string): boolean {
  const target = findLabel(editor, blockId);
  if (!target) return false;

  return editor
    .chain()
    .deleteRange({ from: target.pos, to: target.pos + target.node.nodeSize })
    .run();
}

/**
 * Replaces the label text and drops the provisional marking: an edited label is
 * the user's own words, not a suggestion.
 */
export function editLabel(editor: Editor, blockId: string, text: string): boolean {
  const target = findLabel(editor, blockId);
  if (!target) return false;

  const trimmed = text.trim();
  if (trimmed === "") return false;

  const { schema } = editor;
  const replacement = schema.nodes["heading"]?.create(
    { ...target.node.attrs, source: null, provisional: null },
    schema.text(trimmed),
  );
  if (!replacement) return false;

  return editor
    .chain()
    .command(({ tr }) => {
      tr.replaceWith(target.pos, target.pos + target.node.nodeSize, replacement);
      return true;
    })
    .run();
}
