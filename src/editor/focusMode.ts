import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const focusModePluginKey = new PluginKey<boolean>("focusMode");

/**
 * Dims every top-level block except the one the cursor is in. The plugin state
 * is toggled through a transaction meta, so switching focus mode never rewrites
 * the document or adds history entries.
 */
export const FocusMode = Extension.create({
  name: "focusMode",

  addProseMirrorPlugins() {
    return [
      new Plugin<boolean>({
        key: focusModePluginKey,
        state: {
          init: () => false,
          apply: (transaction, value) => {
            const meta = transaction.getMeta(focusModePluginKey);
            return typeof meta === "boolean" ? meta : value;
          },
        },
        props: {
          decorations(state) {
            if (!focusModePluginKey.getState(state)) return null;

            const { $from } = state.selection;
            if ($from.depth < 1) return null;

            const pos = $from.before(1);
            const node = state.doc.nodeAt(pos);
            if (!node) return null;

            return DecorationSet.create(state.doc, [
              Decoration.node(pos, pos + node.nodeSize, { class: "is-active-block" }),
            ]);
          },
        },
      }),
    ];
  },
});

export function setFocusMode(editor: Editor, enabled: boolean): void {
  editor.view.dispatch(editor.state.tr.setMeta(focusModePluginKey, enabled));
}
