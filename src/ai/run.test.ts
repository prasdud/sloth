import { afterEach, describe, expect, it } from "vitest";

import { activeAiRun, beginAiRun, endAiRun } from "./run";

afterEach(() => endAiRun());

describe("AI run guard", () => {
  it("starts idle", () => {
    expect(activeAiRun()).toBeNull();
  });

  it("allows one active run and refuses a second", () => {
    expect(beginAiRun("review")).toBe(true);
    expect(activeAiRun()).toBe("review");

    expect(beginAiRun("refactor")).toBe(false);
    expect(beginAiRun("review")).toBe(false);
    expect(activeAiRun()).toBe("review");
  });

  it("allows a new run after the active one ends", () => {
    expect(beginAiRun("test")).toBe(true);
    endAiRun();
    expect(activeAiRun()).toBeNull();

    expect(beginAiRun("refactor")).toBe(true);
    expect(activeAiRun()).toBe("refactor");
  });
});
