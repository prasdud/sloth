import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

import { isUuidV7, uuidv7 } from "./uuid";

/** Every block node carries a persistent id. Inline text nodes never do. */
export const BLOCK_NODE_TYPES = [
  "paragraph",
  "heading",
  "blockquote",
  "codeBlock",
  "bulletList",
  "orderedList",
  "listItem",
  "table",
  "tableRow",
  "tableCell",
  "tableHeader",
  "horizontalRule",
] as const;

const blockIdPluginKey = new PluginKey("blockId");

export interface BlockIdOptions {
  /** Injectable for deterministic tests. */
  generate?: () => string;
}

/**
 * Assigns a UUIDv7 to every block that lacks one and re-ids duplicates.
 *
 * Duplicates are the interesting case: copy/paste, duplication, and undo can
 * produce two nodes carrying the same id. The first occurrence keeps it, later
 * ones get a fresh id. Existing ids are never rewritten, so comments and flags
 * in later phases keep pointing at the same block.
 */
export const BlockId = Extension.create<BlockIdOptions>({
  name: "blockId",

  addOptions() {
    return { generate: () => uuidv7() };
  },

  addGlobalAttributes() {
    return [
      {
        types: [...BLOCK_NODE_TYPES],
        attributes: {
          blockId: {
            default: null,
            keepOnSplit: true,
            parseHTML: (element) => element.getAttribute("data-block-id"),
            renderHTML: (attributes) =>
              typeof attributes["blockId"] === "string"
                ? { "data-block-id": attributes["blockId"] }
                : {},
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    const generate = this.options.generate ?? (() => uuidv7());

    return [
      new Plugin({
        key: blockIdPluginKey,
        appendTransaction: (transactions, _oldState, newState) => {
          const changed = transactions.some((transaction) => transaction.docChanged);
          if (!changed) return null;

          const seen = new Set<string>();
          const assignments: Array<{ pos: number; blockId: string }> = [];

          newState.doc.descendants((node, pos) => {
            if (!node.isBlock) return true;

            const existing = node.attrs["blockId"];
            if (!isUuidV7(existing) || seen.has(existing)) {
              assignments.push({ pos, blockId: generate() });
            } else {
              seen.add(existing);
            }

            return true;
          });

          if (assignments.length === 0) return null;

          const transaction = newState.tr;
          for (const assignment of assignments) {
            const node = transaction.doc.nodeAt(assignment.pos);
            if (!node) continue;
            transaction.setNodeMarkup(assignment.pos, undefined, {
              ...node.attrs,
              blockId: assignment.blockId,
            });
          }
          // Id bookkeeping is not a user edit: keep it out of undo history.
          transaction.setMeta("addToHistory", false);
          return transaction;
        },
      }),
    ];
  },
});

/* ------------------------------------------------------------------------- *
 * Load-time normalisation.
 *
 * Assigning ids through an editor transaction would fire an update and make a
 * freshly opened page look "dirty" (and autosave it). Instead, the document is
 * normalised as JSON before the editor is constructed. The plugin above covers
 * everything that happens afterwards.
 * ------------------------------------------------------------------------- */

interface JsonNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: JsonNode[];
  [key: string]: unknown;
}

const BLOCK_TYPES = new Set<string>(BLOCK_NODE_TYPES);

/** Assigns ids to blocks that lack one and re-ids duplicates, in document order. */
export function ensureBlockIds<T extends JsonNode>(
  doc: T,
  generate: () => string = uuidv7,
): T {
  const seen = new Set<string>();

  const visit = (node: JsonNode): JsonNode => {
    const clone: JsonNode = { ...node };

    if (typeof clone.type === "string" && BLOCK_TYPES.has(clone.type)) {
      const attrs: Record<string, unknown> = { ...(clone.attrs ?? {}) };
      const existing = attrs["blockId"];

      if (!isUuidV7(existing) || seen.has(existing)) {
        const assigned = generate();
        attrs["blockId"] = assigned;
        seen.add(assigned);
      } else {
        seen.add(existing);
      }

      clone.attrs = attrs;
    }

    if (Array.isArray(clone.content)) {
      clone.content = clone.content.map(visit);
    }

    return clone;
  };

  return visit(doc) as T;
}
