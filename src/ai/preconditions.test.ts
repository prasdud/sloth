import { describe, expect, it } from "vitest";

import { preconditionReasons, type PreconditionInput } from "./preconditions";

const ready: PreconditionInput = {
  keyConfigured: true,
  unitCount: 3,
  wordCount: 42,
  activeAiRun: null,
};

describe("AI precondition reasons", () => {
  it("enables both actions when every precondition is met", () => {
    expect(preconditionReasons(ready)).toEqual({ review: null, refactor: null });
  });

  it("waits while the key status is loading", () => {
    const reasons = preconditionReasons({ ...ready, keyConfigured: null });
    expect(reasons.review).toContain("Checking API key");
    expect(reasons.refactor).toContain("Checking API key");
  });

  it("explains how to add a missing key in Settings", () => {
    const reasons = preconditionReasons({ ...ready, keyConfigured: false });
    expect(reasons.review).toContain("Settings");
    expect(reasons.review).toContain("AI Provider");
    expect(reasons.review).toContain("Review");
    expect(reasons.refactor).toContain("Refactor");
  });

  it("disables both while another AI request is active", () => {
    const reasons = preconditionReasons({ ...ready, activeAiRun: "test" });
    expect(reasons.review).toContain("already running");
    expect(reasons.refactor).toContain("already running");
  });

  it("disables both on an empty page", () => {
    const reasons = preconditionReasons({ ...ready, unitCount: 0, wordCount: 0 });
    expect(reasons.review).toContain("empty");
    expect(reasons.refactor).toContain("empty");
  });

  it("disables both over 15,000 words and says to split the page", () => {
    const reasons = preconditionReasons({ ...ready, wordCount: 15_001 });
    expect(reasons.review).toContain("15,000");
    expect(reasons.review).toContain("Split this page first.");
    expect(reasons.refactor).toContain("15,000");
    expect(reasons.refactor).toContain("Split this page first.");
  });

  it("allows exactly 15,000 words", () => {
    expect(preconditionReasons({ ...ready, wordCount: 15_000 })).toEqual({
      review: null,
      refactor: null,
    });
  });

  it("disables Refactor for a single unit but still allows Review", () => {
    const reasons = preconditionReasons({ ...ready, unitCount: 1, wordCount: 10 });
    expect(reasons.review).toBeNull();
    expect(reasons.refactor).toContain("at least two sentences or blocks");
  });
});
