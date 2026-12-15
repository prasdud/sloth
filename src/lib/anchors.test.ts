import { describe, expect, it } from "vitest";

import {
  anchorQuote,
  reanchorAnchor,
  resolveAnchor,
  resolveQuoteInText,
} from "./anchors";

describe("quote anchoring", () => {
  it("resolves a single quote", () => {
    const text = "The 40% figure has no source.";
    expect(resolveQuoteInText(text, "40% figure")).toEqual({ start: 4, end: 14 });
    expect(anchorQuote(text, "40% figure")).toMatchObject({
      quote: "40% figure",
      unanchored: false,
    });
  });

  it("uses prefix and suffix for duplicate quotes", () => {
    const text = "alpha beta alpha gamma alpha";
    expect(resolveQuoteInText(text, "alpha", "beta ", " gamma")).toEqual({
      start: 11,
      end: 16,
    });
    expect(resolveQuoteInText(text, "alpha", "", " gamma")).toEqual({
      start: 11,
      end: 16,
    });
  });

  it("falls back to the first occurrence when context is ambiguous", () => {
    expect(resolveQuoteInText("x foo x foo", "foo", "", "")).toEqual({
      start: 2,
      end: 5,
    });
  });

  it("marks an inexact quote unanchored but keeps the quote text", () => {
    const anchored = anchorQuote("The 40% figure has no source.", "missing");
    expect(anchored).toEqual({
      quote: "missing",
      prefix: "",
      suffix: "",
      unanchored: true,
    });
  });

  it("resolves whole-block comments and orphans", () => {
    const blocks = [{ blockId: "b", text: "Hello world." }];
    expect(
      resolveAnchor(blocks, { blockId: "b", quote: "", prefix: "", suffix: "" }),
    ).toMatchObject({ status: "anchored", start: 0, end: 12 });
    expect(
      resolveAnchor(blocks, { blockId: "gone", quote: "", prefix: "", suffix: "" }),
    ).toMatchObject({ status: "orphaned" });
    expect(
      resolveAnchor(blocks, { blockId: "b", quote: "missing", prefix: "", suffix: "" }),
    ).toMatchObject({ status: "unanchored" });
  });

  it("re-anchors a split sentence into its new block with fresh context", () => {
    const original = "First sentence. Second sentence.";
    const anchored = anchorQuote(original, "Second sentence.");
    const reanchored = reanchorAnchor([{ blockId: "b2", text: "Second sentence." }], {
      blockId: "old",
      ...anchored,
    });
    expect(reanchored).toEqual({ blockId: "b2", prefix: "", suffix: "" });
  });

  it("returns null when the quote and block are gone", () => {
    expect(
      reanchorAnchor([{ blockId: "b", text: "new text" }], {
        blockId: "old",
        quote: "vanished",
        prefix: "",
        suffix: "",
      }),
    ).toBeNull();
  });
});
