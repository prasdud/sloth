import { describe, expect, it } from "vitest";

import { isUuidV7 } from "../editor/uuid";
import {
  applyPlan,
  buildRefactorPayload,
  isIncompletePlan,
  validatePlan,
  verifyVerbatim,
} from "./refactor";

const ids = {
  a: "0193a5c2-0000-7000-8000-00000000000a",
  b: "0193a5c2-0000-7000-8000-00000000000b",
  c: "0193a5c2-0000-7000-8000-00000000000c",
  d: "0193a5c2-0000-7000-8000-00000000000d",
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

const blocks = () => buildRefactorPayload("Draft", doc()).blocks;

const outline = {
  type: "outline",
  items: [
    { kind: "label", text: "Opening", level: 2 },
    { kind: "block", blockId: ids.a },
    { kind: "label", text: "Middle", level: 3 },
    { kind: "block", blockId: ids.c },
    { kind: "block", blockId: ids.b },
  ],
};

const cuts = { type: "cuts", blockIds: [ids.d] };
const flag = {
  type: "flag",
  blockId: ids.b,
  role: "core_thesis",
  reason: "This is the claim.",
};

describe("refactor plan validation", () => {
  it("accepts a complete plan", () => {
    const result = validatePlan([outline, cuts, flag], blocks());
    expect(result.errors).toEqual([]);
    expect(result.plan?.outline).toHaveLength(5);
    expect(result.plan?.cuts).toEqual([ids.d]);
    expect(result.plan?.flags).toHaveLength(1);
  });

  it("rejects a plan with a missing block", () => {
    const short = {
      ...outline,
      items: outline.items.filter(
        (item) => !(item.kind === "block" && item.blockId === ids.b),
      ),
    };
    const result = validatePlan([short, cuts], blocks());
    expect(result.plan).toBeNull();
    expect(result.errors.join(" ")).toContain("missing");
  });

  it("rejects a block that appears twice", () => {
    const duplicated = {
      ...outline,
      items: [...outline.items, { kind: "block", blockId: ids.a }],
    };
    const result = validatePlan([duplicated, cuts], blocks());
    expect(result.plan).toBeNull();
    expect(result.errors.join(" ")).toContain("more than once");
  });

  it("rejects unknown blocks and missing lines", () => {
    const unknown = { ...cuts, blockIds: ["nope"] };
    expect(validatePlan([outline, unknown], blocks()).plan).toBeNull();
    expect(validatePlan([outline], blocks()).errors.join(" ")).toContain("no cuts line");
    expect(validatePlan([cuts], blocks()).errors.join(" ")).toContain("no outline line");
  });

  it("enforces label limits", () => {
    const longLabel = {
      ...outline,
      items: [
        { kind: "label", text: "one two three four five six seven", level: 2 },
        ...outline.items,
      ],
    };
    expect(validatePlan([longLabel, cuts], blocks()).plan).toBeNull();

    const badLevel = {
      ...outline,
      items: [{ kind: "label", text: "Title", level: 1 }, ...outline.items],
    };
    expect(validatePlan([badLevel, cuts], blocks()).plan).toBeNull();
  });

  it("rejects unknown flag roles and empty plans", () => {
    expect(
      validatePlan([outline, cuts, { ...flag, role: "rewrite" }], blocks()).plan,
    ).toBeNull();

    const everythingCut = { type: "outline", items: [] };
    const allCuts = { type: "cuts", blockIds: [ids.a, ids.b, ids.c, ids.d] };
    expect(validatePlan([everythingCut, allCuts], blocks()).plan).toBeNull();
  });

  it("classifies incomplete plans", () => {
    const missingBlock = validatePlan(
      [
        {
          ...outline,
          items: outline.items.filter(
            (item) => !(item.kind === "block" && item.blockId === ids.b),
          ),
        },
        cuts,
      ],
      blocks(),
    );
    expect(isIncompletePlan(missingBlock.errors)).toBe(true);

    expect(isIncompletePlan(validatePlan([cuts], blocks()).errors)).toBe(true);
    expect(isIncompletePlan(validatePlan([outline], blocks()).errors)).toBe(true);

    const duplicated = {
      ...outline,
      items: [...outline.items, { kind: "block", blockId: ids.a }],
    };
    expect(isIncompletePlan(validatePlan([duplicated, cuts], blocks()).errors)).toBe(
      false,
    );
    expect(isIncompletePlan(["a line was not an object"])).toBe(false);
    expect(isIncompletePlan([])).toBe(false);
  });
});

describe("applyPlan", () => {
  it("reorders, labels and cuts without touching block text", () => {
    const result = validatePlan([outline, cuts], blocks()).plan;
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
  });

  it("assigns fresh unique UUIDv7 block IDs to labels and preserves kept block IDs", () => {
    const result = validatePlan([outline, cuts], blocks()).plan!;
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
  });

  it("keeps every surviving word byte-identical", () => {
    const result = validatePlan([outline, cuts], blocks()).plan!;
    const applied = applyPlan(doc(), result);
    expect(verifyVerbatim(doc(), applied.docJson)).toEqual({ ok: true, mismatched: [] });
  });

  it("detects a rewritten block", () => {
    const result = validatePlan([outline, cuts], blocks()).plan!;
    const applied = applyPlan(doc(), result);
    const tampered = applied.docJson.replace("second", "second, improved");

    const check = verifyVerbatim(doc(), tampered);
    expect(check.ok).toBe(false);
    expect(check.mismatched).toContain(ids.b);
  });
});
