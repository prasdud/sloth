import { describe, expect, it } from "vitest";

import {
  buildAiUnits,
  joinInline,
  segmentRanges,
  textOf,
  trimInline,
  type ParagraphUnit,
} from "./segments";

const ids = {
  a: "0193a5c2-0000-7000-8000-00000000000a",
  b: "0193a5c2-0000-7000-8000-00000000000b",
  c: "0193a5c2-0000-7000-8000-00000000000c",
};

function doc(content: unknown[]): string {
  return JSON.stringify({ type: "doc", content });
}

function paragraph(id: string, content: unknown[]): unknown {
  return { type: "paragraph", attrs: { blockId: id }, content };
}

describe("segment ranges", () => {
  it("partitions a punctuated paragraph, including whitespace", () => {
    const text = "First sentence. Second one! Third?";
    const ranges = segmentRanges(text);
    expect(ranges.map((range) => text.slice(range.start, range.end))).toEqual([
      "First sentence. ",
      "Second one! ",
      "Third?",
    ]);
    expect(ranges.map((range) => text.slice(range.start, range.end)).join("")).toBe(text);
  });

  it("handles ellipses, closing quotes, and decimals", () => {
    const text = 'We grew 3.5x... "Really?" Yes。';
    const pieces = segmentRanges(text).map((range) => text.slice(range.start, range.end));
    expect(pieces).toEqual(["We grew 3.5x... ", '"Really?" ', "Yes。"]);
  });

  it("treats hard breaks as boundaries", () => {
    const units = buildAiUnits(
      doc([
        paragraph(ids.a, [
          { type: "text", text: "line one" },
          { type: "hardBreak" },
          { type: "text", text: "line two" },
        ]),
      ]),
    );
    expect(units).toHaveLength(2);
    expect(units.map((unit) => unit.text)).toEqual(["line one\n", "line two"]);
  });

  it("splits long unpunctuated runs into bounded chunks without losing text", () => {
    const words = Array.from({ length: 145 }, (_, index) => `w${index}`).join(" ");
    const ranges = segmentRanges(words);
    expect(ranges.length).toBeGreaterThan(1);
    for (const range of ranges) {
      const slice = words.slice(range.start, range.end).trim();
      expect(slice.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(60);
    }
    expect(ranges.map((range) => words.slice(range.start, range.end)).join("")).toBe(
      words,
    );
  });

  it("prefers climbing out at clause punctuation before 60 words", () => {
    const first = Array.from({ length: 20 }, (_, index) => `a${index}`).join(" ");
    const rest = Array.from({ length: 60 }, (_, index) => `b${index}`).join(" ");
    const text = `${first}, ${rest}`;
    const pieces = segmentRanges(text).map((range) => text.slice(range.start, range.end));
    expect(pieces[0]).toBe(`${first}, `);
  });
});

describe("buildAiUnits", () => {
  it("keeps paragraph inline marks and hard breaks inside slices", () => {
    const units = buildAiUnits(
      doc([
        paragraph(ids.a, [
          { type: "text", text: "Plain. " },
          {
            type: "text",
            text: "Bold claim.",
            marks: [{ type: "bold" }],
          },
          { type: "hardBreak" },
          { type: "text", text: "Tail" },
        ]),
      ]),
    );

    expect(units.map((unit) => unit.unitId)).toEqual([
      `${ids.a}:0`,
      `${ids.a}:1`,
      `${ids.a}:2`,
    ]);
    expect(units.every((unit) => !unit.atomic)).toBe(true);

    const second = units[1] as ParagraphUnit;
    expect(second.text).toBe("Bold claim.\n");
    expect(second.content).toEqual([
      { type: "text", text: "Bold claim.", marks: [{ type: "bold" }] },
      { type: "hardBreak" },
    ]);
    expect(second.content[0]?.marks).toEqual([{ type: "bold" }]);
  });

  it("keeps headings, code blocks, containers, and empty paragraphs atomic", () => {
    const units = buildAiUnits(
      doc([
        {
          type: "heading",
          attrs: { blockId: ids.a, level: 2 },
          content: [{ type: "text", text: "Heading" }],
        },
        paragraph(ids.b, []),
        {
          type: "bulletList",
          attrs: { blockId: ids.c },
          content: [
            {
              type: "listItem",
              attrs: { blockId: `${ids.c}-item` },
              content: [paragraph(`${ids.c}-p`, [{ type: "text", text: "item" }])],
            },
          ],
        },
      ]),
    );

    expect(units).toHaveLength(3);
    expect(units.map((unit) => unit.atomic)).toEqual([true, true, true]);
    expect(units[0]?.unitId).toBe(`${ids.a}:0`);
    expect(units[0]?.text).toBe("Heading");
    expect(units[1]?.text).toBe("");
    expect(units[2]?.type).toBe("bulletList");
    expect(units[2]?.text).toBe("item");
  });

  it("does not create a paragraph unit for a one-sentence paragraph differently", () => {
    const units = buildAiUnits(
      doc([paragraph(ids.a, [{ type: "text", text: "Only one sentence." }])]),
    );
    expect(units).toHaveLength(1);
    expect(units[0]?.atomic).toBe(false);
  });

  it("ignores malformed json and blocks without ids", () => {
    expect(buildAiUnits("{not json")).toEqual([]);
    expect(buildAiUnits(doc([{ type: "paragraph", content: [] }]))).toEqual([]);
  });
});

describe("inline join helpers", () => {
  it("trims boundary whitespace and joins groups with one space", () => {
    const first = trimInline([{ type: "text", text: "  First. " }]);
    const second = trimInline([{ type: "text", text: " Second.  " }]);
    expect(textOf({ content: joinInline([first, second]) })).toBe("First. Second.");
  });

  it("inserts one space between groups and merges adjacent same-mark text", () => {
    const joined = joinInline([
      [{ type: "text", text: "A" }],
      [{ type: "text", text: "B", marks: [{ type: "bold" }] }],
    ]);
    expect(joined).toEqual([
      { type: "text", text: "A " },
      { type: "text", text: "B", marks: [{ type: "bold" }] },
    ]);
    expect(
      trimInline([
        { type: "text", text: "  B", marks: [{ type: "bold" }] },
        { type: "text", text: "C  ", marks: [{ type: "bold" }] },
      ]),
    ).toEqual([{ type: "text", text: "BC", marks: [{ type: "bold" }] }]);
  });
});
