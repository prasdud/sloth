import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

import {
  resolveQuoteInText,
  type CommentAnchor,
  type QuotePosition,
} from "../lib/anchors";

interface ResolvedHighlight {
  id: string;
  from: number;
  to: number;
  wholeBlock: boolean;
}

interface HighlightState {
  comments: ResolvedHighlight[];
  activeId: string | null;
}

interface HighlightMeta {
  comments: CommentAnchor[];
  activeId: string | null;
}

export const commentHighlightsKey = new PluginKey<HighlightState>("commentHighlights");

export interface DocRange {
  from: number;
  to: number;
  wholeBlock: boolean;
}

function findBlock(doc: PmNode, blockId: string): { node: PmNode; pos: number } | null {
  let found: { node: PmNode; pos: number } | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.attrs["blockId"] === blockId) {
      found = { node, pos };
      return false;
    }
    return true;
  });
  return found;
}

export function findBlockPosition(doc: PmNode, blockId: string): number | null {
  return findBlock(doc, blockId)?.pos ?? null;
}

function blockText(
  node: PmNode,
  pos: number,
): { text: string; mapOffset: (offset: number) => number } {
  let text = "";
  const segments: Array<{ textStart: number; textEnd: number; docStart: number }> = [];

  node.forEach((child, offset) => {
    const childText = child.isText
      ? (child.text ?? "")
      : child.type.name === "hardBreak"
        ? "\n"
        : child.textContent;
    if (childText === "") return;
    const textStart = text.length;
    text += childText;
    segments.push({
      textStart,
      textEnd: text.length,
      docStart: pos + 1 + offset,
    });
  });

  const contentEnd = pos + 1 + node.content.size;

  const mapOffset = (offset: number): number => {
    if (offset <= 0) return pos + 1;
    if (offset >= text.length) return contentEnd;
    for (const segment of segments) {
      if (offset <= segment.textEnd) {
        return segment.docStart + (offset - segment.textStart);
      }
    }
    return contentEnd;
  };

  return { text, mapOffset };
}

function resolveQuoteInBlock(
  text: string,
  anchor: Pick<CommentAnchor, "quote" | "prefix" | "suffix">,
): QuotePosition | null {
  const quote = anchor.quote.trim();
  if (quote === "") return null;
  return resolveQuoteInText(text, quote, anchor.prefix, anchor.suffix);
}

/** Resolves an anchor to ProseMirror positions in the current doc. */
export function findAnchorRange(
  doc: PmNode,
  anchor: Pick<CommentAnchor, "blockId" | "quote" | "prefix" | "suffix">,
): DocRange | null {
  const block = findBlock(doc, anchor.blockId);
  if (!block) return null;

  if (anchor.quote.trim() === "") {
    return {
      from: block.pos,
      to: block.pos + block.node.nodeSize,
      wholeBlock: true,
    };
  }

  const { text, mapOffset } = blockText(block.node, block.pos);
  const quote = resolveQuoteInBlock(text, anchor);
  if (!quote) return null;
  return {
    from: mapOffset(quote.start),
    to: mapOffset(quote.end),
    wholeBlock: false,
  };
}

/**
 * Underlines the exact quoted spans of open review comments. The decoration
 * set is driven by a transaction meta, never editor content, so highlighting
 * cannot alter the document or undo history.
 */
export const CommentHighlights = Extension.create({
  name: "commentHighlights",

  addProseMirrorPlugins() {
    return [
      new Plugin<HighlightState>({
        key: commentHighlightsKey,
        state: {
          init: () => ({ comments: [], activeId: null }),
          apply: (transaction, value) => {
            const rawMeta = transaction.getMeta(commentHighlightsKey) as unknown;
            if (rawMeta !== undefined && rawMeta !== null) {
              const meta =
                typeof rawMeta === "object" ? (rawMeta as Partial<HighlightMeta>) : {};
              const anchors = Array.isArray(meta.comments)
                ? meta.comments.filter(
                    (anchor): anchor is CommentAnchor =>
                      typeof anchor === "object" &&
                      anchor !== null &&
                      typeof anchor.id === "string" &&
                      typeof anchor.blockId === "string" &&
                      typeof anchor.quote === "string" &&
                      typeof anchor.prefix === "string" &&
                      typeof anchor.suffix === "string",
                  )
                : [];
              const resolved: ResolvedHighlight[] = [];
              for (const anchor of anchors) {
                const range = findAnchorRange(transaction.doc, anchor);
                if (!range) continue;
                resolved.push({ id: anchor.id, ...range });
              }
              return {
                comments: resolved,
                activeId: typeof meta.activeId === "string" ? meta.activeId : null,
              };
            }

            if (!transaction.docChanged || value.comments.length === 0) {
              return value;
            }

            const size = transaction.doc.content.size;
            const comments = value.comments.map((comment) => {
              const from = transaction.mapping.map(comment.from, 1);
              const to = transaction.mapping.map(comment.to, -1);
              return {
                ...comment,
                from: Math.max(0, Math.min(from, size)),
                to: Math.max(0, Math.min(to, size)),
              };
            });
            return { ...value, comments };
          },
        },
        props: {
          decorations(state) {
            const current = commentHighlightsKey.getState(state);
            if (!current || current.comments.length === 0) return null;

            const decorations: Decoration[] = [];
            for (const comment of current.comments) {
              if (comment.to <= comment.from) continue;
              const active = current.activeId === comment.id;
              if (comment.wholeBlock) {
                decorations.push(
                  Decoration.node(comment.from, comment.to, {
                    class: active ? "has-comment is-active-comment" : "has-comment",
                  }),
                );
              } else {
                decorations.push(
                  Decoration.inline(comment.from, comment.to, {
                    class: active ? "has-comment is-active-comment" : "has-comment",
                  }),
                );
              }
            }

            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});

export function setCommentHighlights(
  editor: Editor,
  comments: CommentAnchor[],
  activeId: string | null = null,
): void {
  editor.view.dispatch(
    editor.state.tr.setMeta(commentHighlightsKey, {
      comments,
      activeId,
    } satisfies HighlightMeta),
  );
}
