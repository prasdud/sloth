import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type FlagRoles = Record<
  string,
  "core_thesis" | "go_deeper" | "tangent" | "unverified"
>;

export const flagMarksKey = new PluginKey<FlagRoles>("flagMarks");

/**
 * The refactor gutter: role-coloured rules on flagged blocks. Purely a
 * decoration, so flags never enter the document or the undo history.
 */
export const FlagMarks = Extension.create({
  name: "flagMarks",

  addProseMirrorPlugins() {
    return [
      new Plugin<FlagRoles>({
        key: flagMarksKey,
        state: {
          init: () => ({}),
          apply: (transaction, value) => {
            const meta = transaction.getMeta(flagMarksKey);
            return meta && typeof meta === "object" ? (meta as FlagRoles) : value;
          },
        },
        props: {
          decorations(state) {
            const roles = flagMarksKey.getState(state) ?? {};
            const ids = Object.keys(roles);
            if (ids.length === 0) return null;

            const decorations: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              if (!node.isBlock) return true;
              const blockId = node.attrs["blockId"];
              if (typeof blockId === "string" && blockId in roles) {
                decorations.push(
                  Decoration.node(pos, pos + node.nodeSize, {
                    class: `has-flag flag-${roles[blockId]}`,
                  }),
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

export function setFlagMarks(editor: Editor, roles: FlagRoles): void {
  editor.view.dispatch(editor.state.tr.setMeta(flagMarksKey, roles));
}
