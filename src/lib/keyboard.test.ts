import { describe, expect, it } from "vitest";

import { isImeComposing } from "./keyboard";

function keyEvent(init: KeyboardEventInit & { keyCode?: number }): KeyboardEvent {
  const event = new KeyboardEvent("keydown", init);
  Object.defineProperty(event, "keyCode", { value: init.keyCode ?? 0 });
  return event;
}

describe("isImeComposing", () => {
  it("detects active composition via isComposing", () => {
    expect(isImeComposing(keyEvent({ key: "Enter", isComposing: true }))).toBe(true);
  });

  it("detects composition via keyCode 229", () => {
    expect(isImeComposing(keyEvent({ key: "Process", keyCode: 229 }))).toBe(true);
  });

  it("returns false for ordinary key presses", () => {
    expect(isImeComposing(keyEvent({ key: "Enter", keyCode: 13 }))).toBe(false);
  });
});
