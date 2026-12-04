import { Extension } from "@tiptap/core";

/**
 * Marks AI-proposed structural labels. The attributes live on the heading node
 * and render as data attributes so CSS can tint them until the user accepts,
 * rejects, or edits the label (which clears them and makes the text theirs).
 */
export const LabelSource = Extension.create({
  name: "labelSource",

  addGlobalAttributes() {
    return [
      {
        types: ["heading"],
        attributes: {
          source: {
            default: null,
            parseHTML: (element) => element.getAttribute("data-source"),
            renderHTML: (attributes) =>
              typeof attributes["source"] === "string"
                ? { "data-source": attributes["source"] }
                : {},
          },
          provisional: {
            default: null,
            parseHTML: (element) =>
              element.getAttribute("data-provisional") === "true" ? true : null,
            renderHTML: (attributes) =>
              attributes["provisional"] === true ? { "data-provisional": "true" } : {},
          },
        },
      },
    ];
  },
});
