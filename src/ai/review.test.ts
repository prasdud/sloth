import { describe, expect, it } from "vitest";

import type { Annotation } from "../lib/ipc";
import {
  buildReviewPayload,
  collectReviewBlocks,
  countWords,
  noSuggestionsNote,
  orphanedComments,
  parseJsonlLines,
  validateReview,
} from "./review";

function doc(): string {
  return JSON.stringify({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 1, blockId: "0193a5c2-0000-7000-8000-00000000000a" },
        content: [{ type: "text", text: "Title" }],
      },
      {
        type: "paragraph",
        attrs: { blockId: "0193a5c2-0000-7000-8000-00000000000b" },
        content: [{ type: "text", text: "The 40% figure has no source." }],
      },
      {
        type: "bulletList",
        attrs: { blockId: "0193a5c2-0000-7000-8000-00000000000c" },
        content: [
          {
            type: "listItem",
            attrs: { blockId: "0193a5c2-0000-7000-8000-00000000000d" },
            content: [
              {
                type: "paragraph",
                attrs: { blockId: "0193a5c2-0000-7000-8000-00000000000e" },
                content: [{ type: "text", text: "a claim" }],
              },
            ],
          },
        ],
      },
    ],
  });
}

const blocks = () => collectReviewBlocks(doc());

describe("review payload", () => {
  it("collects leaf text blocks and skips containers", () => {
    const collected = blocks();
    expect(collected.map((block) => block.blockId)).toEqual([
      "0193a5c2-0000-7000-8000-00000000000a",
      "0193a5c2-0000-7000-8000-00000000000b",
      "0193a5c2-0000-7000-8000-00000000000e",
    ]);
    expect(collected[1]?.text).toBe("The 40% figure has no source.");
  });

  it("carries the mode, title, roles and a word count", () => {
    const built = buildReviewPayload("Draft", doc());
    expect(built.payload.mode).toBe("review");
    expect(built.payload.pageTitle).toBe("Draft");
    expect(built.payload.roles).toContain("needs_source");
    expect(built.words).toBe(countWords(built.payload.blocks));
    expect(built.tooLong).toBe(false);
  });

  it("flags pages over the 15k-word cap", () => {
    const long = {
      type: "doc",
      content: Array.from({ length: 20_000 }, (_, index) => ({
        type: "paragraph",
        attrs: {
          blockId: `0193a5c2-0000-7000-8000-${index.toString(16).padStart(12, "0")}`,
        },
        content: [{ type: "text", text: "word" }],
      })),
    };
    const built = buildReviewPayload("Long", JSON.stringify(long));
    expect(built.tooLong).toBe(true);
  });

  it("returns no blocks for malformed json", () => {
    expect(collectReviewBlocks("{not json")).toEqual([]);
  });
});

describe("JSONL parsing", () => {
  it("keeps the incomplete tail for the next chunk", () => {
    const parsed = parseJsonlLines('{"type":"comment"}\n{"type":"com');
    expect(parsed.objects).toHaveLength(1);
    expect(parsed.rest).toBe('{"type":"com');
  });

  it("counts invalid lines without throwing", () => {
    const parsed = parseJsonlLines('not json\n{"ok":true}\n\n');
    expect(parsed.objects).toHaveLength(1);
    expect(parsed.rejected[0]?.reason).toBe("not valid JSON");
  });
});

describe("review validation", () => {
  const valid = {
    type: "comment",
    blockId: "0193a5c2-0000-7000-8000-00000000000b",
    role: "needs_source",
    quote: "The 40% figure",
    reason: "No attribution for this figure.",
  };

  it("accepts a well-formed comment", () => {
    const result = validateReview([valid], blocks(), 100);
    expect(result.comments).toHaveLength(1);
    expect(result.comments[0]?.unanchored).toBe(false);
    expect(result.rejected).toHaveLength(0);
  });

  it("rejects unknown blocks, roles, types and reasons", () => {
    const result = validateReview(
      [
        { ...valid, blockId: "nope" },
        { ...valid, role: "rewrite" },
        { ...valid, type: "suggestion" },
        { ...valid, reason: "" },
        { ...valid, reason: "x".repeat(161) },
        { ...valid, reason: "two\nlines" },
      ],
      blocks(),
      100,
    );

    expect(result.comments).toHaveLength(0);
    expect(result.rejected).toHaveLength(6);
  });

  it("keeps an inexact quote visible and marks it unanchored", () => {
    const result = validateReview(
      [{ ...valid, quote: "not in the block" }],
      blocks(),
      100,
    );
    expect(result.comments[0]?.unanchored).toBe(true);
    expect(result.comments[0]?.quote).toBe("not in the block");
    expect(result.comments[0]?.prefix).toBe("");
  });

  it("caps comments at 12 per 1,000 words and never above 60", () => {
    const many = Array.from({ length: 80 }, () => valid);
    expect(validateReview(many, blocks(), 1000).comments).toHaveLength(12);
    expect(validateReview(many, blocks(), 20_000).comments).toHaveLength(60);
  });

  it("never mutates the block list it validates against", () => {
    const before = JSON.stringify(blocks());
    validateReview([valid], blocks(), 100);
    expect(JSON.stringify(blocks())).toBe(before);
  });

  it("validates incrementally as complete lines arrive", () => {
    const second = { ...valid, role: "inaccurate", reason: "Too strong." };
    let buffer = "";
    let objects: unknown[] = [];

    const feed = (chunk: string) => {
      buffer += chunk;
      const parsed = parseJsonlLines(buffer);
      objects = objects.concat(parsed.objects);
      buffer = parsed.rest;
      return validateReview(objects, blocks(), 100).comments;
    };

    expect(feed(`${JSON.stringify(valid)}\n{"type":"comment"}`)).toHaveLength(1);

    // A malformed line does not drop already-valid comments.
    const afterBad = feed("\nnot json\n");
    expect(afterBad).toHaveLength(1);

    const afterSecond = feed(`${JSON.stringify(second)}\n`);
    expect(afterSecond.map((comment) => comment.role)).toEqual([
      "needs_source",
      "inaccurate",
    ]);
  });
});

describe("empty review notes", () => {
  it("reports no usable suggestions, with skipped invalid lines when present", () => {
    expect(noSuggestionsNote(0)).toBe("No usable suggestions.");
    expect(noSuggestionsNote(1)).toBe("No usable suggestions. Skipped 1 invalid line.");
    expect(noSuggestionsNote(3)).toBe("No usable suggestions. Skipped 3 invalid lines.");
  });
});

describe("orphans", () => {
  it("flags comments whose block is gone", () => {
    const annotation = (blockId: string): Annotation => ({
      id: "a",
      pageId: "p",
      blockId,
      kind: "comment",
      role: "weak_claim",
      reason: "r",
      quote: "",
      prefix: "",
      suffix: "",
      status: "open",
      createdAt: "2026-12-05T00:00:00Z",
      updatedAt: "2026-12-05T00:00:00Z",
    });

    const orphans = orphanedComments(
      [annotation("gone"), annotation("0193a5c2-0000-7000-8000-00000000000b")],
      blocks(),
    );
    expect(orphans.map((entry) => entry.blockId)).toEqual(["gone"]);
  });
});
