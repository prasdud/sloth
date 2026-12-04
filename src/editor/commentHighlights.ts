import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const commentHighlightsKey = new PluginKey<string[]>("commentHighlights");

/**
 * Underlines the blocks that carry open review comments. The decoration set is
 * driven by a transaction meta rather than by editor content, so highlighting
 * can never alter the document or the undo history.
 */
export const CommentHighlights = Extension.create({
  name: "commentHighlights",

  addProseMirrorPlugins() {
    return [
      new Plugin<string[]>({
        key: commentHighlightsKey,
        state: {
          init: () => [],
          apply: (transaction, value) => {
            const meta = transaction.getMeta(commentHighlightsKey);
            return Array.isArray(meta) ? (meta as string[]) : value;
          },
        },
        props: {
          decorations(state) {
            const blocks = commentHighlightsKey.getState(state) ?? [];
            if (blocks.length === 0) return null;

            const wanted = new Set(blocks);
            const decorations: Decoration[] = [];

            state.doc.descendants((node, pos) => {
              if (!node.isBlock) return true;
              const id = node.attrs["blockId"];
              if (typeof id === "string" && wanted.has(id)) {
                decorations.push(
                  Decoration.node(pos, pos + node.nodeSize, { class: "has-comment" }),
                );
              }
              return true;
            });

            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});

export function setCommentHighlights(editor: Editor, blockIds: string[]): void {
  editor.view.dispatch(editor.state.tr.setMeta(commentHighlightsKey, blockIds));
}
