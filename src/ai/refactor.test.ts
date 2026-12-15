import { describe, expect, it } from "vitest";

import { isUuidV7 } from "../editor/uuid";
import {
  applyPlan,
  buildRefactorPayload,
  isIncompletePlan,
  validatePlan,
  verifyPlanVerbatim,
  verifyVerbatim,
  type OutlineItem,
} from "./refactor";

const ids = {
  a: "0193a5c2-0000-7000-8000-00000000000a",
  b: "0193a5c2-0000-7000-8000-00000000000b",
  c: "0193a5c2-0000-7000-8000-00000000000c",
  d: "0193a5c2-0000-7000-8000-00000000000d",
  p: "0193a5c2-0000-7000-8000-00000000000e",
};

function doc(): string {
  return JSON.stringify({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { blockId: ids.a },
        content: [{ type: "text", text: "first" }],
      },
      {
        type: "paragraph",
        attrs: { blockId: ids.b },
        content: [{ type: "text", text: "second" }],
      },
      {
        type: "paragraph",
        attrs: { blockId: ids.c },
        content: [{ type: "text", text: "third" }],
      },
      {
        type: "paragraph",
        attrs: { blockId: ids.d },
        content: [{ type: "text", text: "fourth" }],
      },
    ],
  });
}

const unit = (id: string, index = 0) => `${id}:${index}`;
const units = () => buildRefactorPayload("Draft", doc()).units;

const outline = {
  type: "outline",
  items: [
    { kind: "label", text: "Opening", level: 2 },
    { kind: "paragraph", unitIds: [unit(ids.a)] },
    { kind: "label", text: "Middle", level: 3 },
    { kind: "paragraph", unitIds: [unit(ids.c)] },
    { kind: "paragraph", unitIds: [unit(ids.b)] },
  ] as OutlineItem[],
};

const cuts = { type: "cuts", unitIds: [unit(ids.d)] };
const flag = {
  type: "flag",
  unitId: unit(ids.b),
  role: "core_thesis",
  reason: "This is the claim.",
};

describe("refactor request", () => {
  it("sends sentence segments from a paragraph block", () => {
    const source = JSON.stringify({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: ids.p },
          content: [{ type: "text", text: "One. Two. Three." }],
        },
      ],
    });
    const built = buildRefactorPayload("Draft", source);
    expect(built.units).toHaveLength(3);
    expect(built.payload.units.map((entry) => entry.unitId)).toEqual([
      unit(ids.p, 0),
      unit(ids.p, 1),
      unit(ids.p, 2),
    ]);
    expect(built.payload.units.map((entry) => entry.text)).toEqual([
      "One.",
      "Two.",
      "Three.",
    ]);
  });
});

describe("refactor plan validation", () => {
  it("accepts a complete plan", () => {
    const result = validatePlan([outline, cuts, flag], units());
    expect(result.errors).toEqual([]);
    expect(result.plan?.outline).toHaveLength(5);
    expect(result.plan?.cuts).toEqual([unit(ids.d)]);
    expect(result.plan?.flags).toHaveLength(1);
  });

  it("rejects a plan with a missing unit", () => {
    const short = {
      ...outline,
      items: outline.items.filter(
        (item) => !(item.kind === "paragraph" && item.unitIds.includes(unit(ids.b))),
      ),
    };
    const result = validatePlan([short, cuts], units());
    expect(result.plan).toBeNull();
    expect(result.errors.join(" ")).toContain("missing");
  });

  it("rejects a unit that appears twice", () => {
    const duplicated = {
      ...outline,
      items: [...outline.items, { kind: "paragraph", unitIds: [unit(ids.a)] }],
    };
    const result = validatePlan([duplicated, cuts], units());
    expect(result.plan).toBeNull();
    expect(result.errors.join(" ")).toContain("more than once");
  });

  it("rejects unknown units and missing lines", () => {
    const unknown = { ...cuts, unitIds: ["nope"] };
    expect(validatePlan([outline, unknown], units()).plan).toBeNull();
    expect(validatePlan([outline], units()).errors.join(" ")).toContain("no cuts line");
    expect(validatePlan([cuts], units()).errors.join(" ")).toContain("no outline line");
  });

  it("enforces label limits", () => {
    const longLabel = {
      ...outline,
      items: [
        { kind: "label", text: "one two three four five six seven", level: 2 },
        ...outline.items,
      ],
    };
    expect(validatePlan([longLabel, cuts], units()).plan).toBeNull();

    const badLevel = {
      ...outline,
      items: [{ kind: "label", text: "Title", level: 1 }, ...outline.items],
    };
    expect(validatePlan([badLevel, cuts], units()).plan).toBeNull();
  });

  it("rejects unknown flag roles and empty plans", () => {
    expect(
      validatePlan([outline, cuts, { ...flag, role: "rewrite" }], units()).plan,
    ).toBeNull();

    const everythingCut = { type: "outline", items: [] };
    const allCuts = {
      type: "cuts",
      unitIds: [unit(ids.a), unit(ids.b), unit(ids.c), unit(ids.d)],
    };
    expect(validatePlan([everythingCut, allCuts], units()).plan).toBeNull();
  });

  it("rejects invalid item shapes and unit kinds", () => {
    const withHeading = JSON.stringify({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { blockId: ids.a, level: 2 },
          content: [{ type: "text", text: "Heading" }],
        },
        {
          type: "paragraph",
          attrs: { blockId: ids.b },
          content: [{ type: "text", text: "Sentence." }],
        },
      ],
    });
    const sourceUnits = buildRefactorPayload("Draft", withHeading).units;
    const sourceCuts = { type: "cuts", unitIds: [] };

    expect(
      validatePlan(
        [
          {
            type: "outline",
            items: [
              { kind: "paragraph", unitIds: [] },
              { kind: "block", unitId: unit(ids.a) },
              { kind: "paragraph", unitIds: [unit(ids.b)] },
            ],
          },
          sourceCuts,
        ],
        sourceUnits,
      ).plan,
    ).toBeNull();

    expect(
      validatePlan(
        [
          {
            type: "outline",
            items: [
              { kind: "paragraph", unitIds: [unit(ids.a)] },
              { kind: "block", unitId: unit(ids.b) },
            ],
          },
          sourceCuts,
        ],
        sourceUnits,
      ).plan,
    ).toBeNull();
  });

  it("classifies incomplete plans", () => {
    const missingUnit = validatePlan(
      [
        {
          ...outline,
          items: outline.items.filter(
            (item) => !(item.kind === "paragraph" && item.unitIds.includes(unit(ids.b))),
          ),
        },
        cuts,
      ],
      units(),
    );
    expect(isIncompletePlan(missingUnit.errors)).toBe(true);

    expect(isIncompletePlan(validatePlan([cuts], units()).errors)).toBe(true);
    expect(isIncompletePlan(validatePlan([outline], units()).errors)).toBe(true);

    const duplicated = {
      ...outline,
      items: [...outline.items, { kind: "paragraph", unitIds: [unit(ids.a)] }],
    };
    expect(isIncompletePlan(validatePlan([duplicated, cuts], units()).errors)).toBe(
      false,
    );
    expect(isIncompletePlan(["a line was not an object"])).toBe(false);
    expect(isIncompletePlan([])).toBe(false);
  });
});

describe("applyPlan", () => {
  it("reorders, labels and cuts without touching text", () => {
    const result = validatePlan([outline, cuts], units()).plan;
    expect(result).not.toBeNull();

    const applied = applyPlan(doc(), result!);
    const parsed = JSON.parse(applied.docJson) as {
      content: Array<Record<string, unknown>>;
    };

    expect(parsed.content.map((node) => node["type"])).toEqual([
      "heading",
      "paragraph",
      "heading",
      "paragraph",
      "paragraph",
    ]);
    const heading = parsed.content[0] as {
      attrs: Record<string, unknown>;
      content: Array<{ text: string }>;
    };
    expect(heading.attrs["provisional"]).toBe(true);
    expect(heading.attrs["source"]).toBe("ai");
    expect(heading.content[0]?.text).toBe("Opening");

    const texts = (parsed.content as Array<{ content?: Array<{ text?: string }> }>).map(
      (node) => node.content?.[0]?.text ?? "",
    );
    expect(texts).toContain("first");
    expect(texts).toContain("third");
    expect(texts).toContain("second");
    expect(texts).not.toContain("fourth");

    expect(applied.cutBlocks).toHaveLength(1);
    expect(JSON.parse(applied.cutBlocks[0]!)).toMatchObject({
      attrs: { blockId: ids.d },
    });
    expect(verifyPlanVerbatim(doc(), applied.docJson, result!)).toEqual({
      ok: true,
      mismatched: [],
    });
  });

  it("assigns fresh unique UUIDv7 labels and preserves intact block IDs", () => {
    const result = validatePlan([outline, cuts], units()).plan!;
    const applied = applyPlan(doc(), result);
    const parsed = JSON.parse(applied.docJson) as {
      content: Array<{
        type: string;
        attrs: Record<string, unknown>;
        content?: Array<{ text?: string }>;
      }>;
    };

    const headings = parsed.content.filter((node) => node.type === "heading");
    const labelIds = headings.map((node) => node.attrs["blockId"]);
    expect(labelIds).toHaveLength(2);
    for (const blockId of labelIds) {
      expect(isUuidV7(blockId)).toBe(true);
    }
    expect(new Set(labelIds).size).toBe(labelIds.length);

    const paragraphs = parsed.content.filter((node) => node.type === "paragraph");
    expect(paragraphs.map((node) => node.attrs["blockId"])).toEqual([
      ids.a,
      ids.c,
      ids.b,
    ]);
    expect(paragraphs.map((node) => node.content?.[0]?.text)).toEqual([
      "first",
      "third",
      "second",
    ]);
    expect(verifyVerbatim(doc(), applied.docJson)).toEqual({
      ok: true,
      mismatched: [],
    });
  });

  it("splits a paragraph into sentence pieces, preserving inline marks", () => {
    const source = JSON.stringify({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: ids.p },
          content: [
            { type: "text", text: "First. " },
            { type: "text", text: "Second.", marks: [{ type: "bold" }] },
          ],
        },
      ],
    });
    const sourceUnits = buildRefactorPayload("Draft", source).units;
    const plan = validatePlan(
      [
        {
          type: "outline",
          items: [
            { kind: "paragraph", unitIds: [unit(ids.p, 1)] },
            { kind: "paragraph", unitIds: [unit(ids.p, 0)] },
          ],
        },
        { type: "cuts", unitIds: [] },
      ],
      sourceUnits,
    ).plan!;

    const applied = applyPlan(source, plan);
    const parsed = JSON.parse(applied.docJson) as {
      content: Array<{
        attrs: Record<string, unknown>;
        content: Array<{ text?: string; marks?: unknown[] }>;
      }>;
    };
    expect(parsed.content.map((node) => node.attrs["blockId"])).toEqual([
      ids.p,
      expect.any(String),
    ]);
    const newId = parsed.content[1]?.attrs["blockId"] as string;
    expect(isUuidV7(newId)).toBe(true);
    expect(newId).not.toBe(ids.p);
    expect(parsed.content[0]?.content).toEqual([
      { type: "text", text: "Second.", marks: [{ type: "bold" }] },
    ]);
    expect(parsed.content[1]?.content).toEqual([{ type: "text", text: "First." }]);
    expect(verifyPlanVerbatim(source, applied.docJson, plan)).toEqual({
      ok: true,
      mismatched: [],
    });
  });

  it("stores a cut sentence as its own restorable cut-pile block", () => {
    const source = JSON.stringify({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: ids.p },
          content: [{ type: "text", text: "One. Two. Three." }],
        },
      ],
    });
    const sourceUnits = buildRefactorPayload("Draft", source).units;
    const plan = validatePlan(
      [
        {
          type: "outline",
          items: [{ kind: "paragraph", unitIds: [unit(ids.p, 0), unit(ids.p, 2)] }],
        },
        { type: "cuts", unitIds: [unit(ids.p, 1)] },
      ],
      sourceUnits,
    ).plan!;
    const applied = applyPlan(source, plan);
    const parsed = JSON.parse(applied.docJson) as {
      content: Array<{
        attrs: Record<string, unknown>;
        content: Array<{ text?: string }>;
      }>;
    };
    expect(parsed.content[0]?.attrs["blockId"]).toBe(ids.p);
    expect(parsed.content[0]?.content[0]?.text).toBe("One. Three.");
    const cut = JSON.parse(applied.cutBlocks[0]!) as {
      type: string;
      attrs: Record<string, unknown>;
      content: Array<{ text?: string }>;
    };
    expect(cut.type).toBe("paragraph");
    expect(cut.content[0]?.text).toBe("Two.");
    expect(isUuidV7(cut.attrs["blockId"])).toBe(true);
    expect(cut.attrs["blockId"]).not.toBe(ids.p);
  });

  it("maps flags onto resulting blocks and drops flags on cut units", () => {
    const source = JSON.stringify({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: ids.p },
          content: [{ type: "text", text: "One. Two." }],
        },
      ],
    });
    const sourceUnits = buildRefactorPayload("Draft", source).units;
    const plan = validatePlan(
      [
        {
          type: "outline",
          items: [
            { kind: "paragraph", unitIds: [unit(ids.p, 1)] },
            { kind: "paragraph", unitIds: [unit(ids.p, 0)] },
          ],
        },
        { type: "cuts", unitIds: [] },
        {
          type: "flag",
          unitId: unit(ids.p, 1),
          role: "core_thesis",
          reason: "Main point.",
        },
      ],
      sourceUnits,
    ).plan!;
    const applied = applyPlan(source, plan);
    expect(applied.flags).toHaveLength(1);
    expect(applied.flags[0]).toMatchObject({ blockId: ids.p, role: "core_thesis" });

    const cutPlan = validatePlan(
      [
        {
          type: "outline",
          items: [{ kind: "paragraph", unitIds: [unit(ids.p, 0)] }],
        },
        { type: "cuts", unitIds: [unit(ids.p, 1)] },
        {
          type: "flag",
          unitId: unit(ids.p, 1),
          role: "tangent",
          reason: "Set aside.",
        },
      ],
      sourceUnits,
    ).plan!;
    expect(applyPlan(source, cutPlan).flags).toEqual([]);
  });

  it("detects tampered text or formatting", () => {
    const result = validatePlan([outline, cuts], units()).plan!;
    const applied = applyPlan(doc(), result);
    const tampered = applied.docJson.replace("second", "second, improved");
    const check = verifyPlanVerbatim(doc(), tampered, result);
    expect(check.ok).toBe(false);
    expect(check.mismatched).toContain(ids.b);

    const textTamper = applied.docJson.replace("second", "second, improved");
    expect(verifyVerbatim(doc(), textTamper).ok).toBe(false);
  });
});
