import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import { PathText } from "./PathText";

describe("PathText", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("copies the complete path and confirms the action", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(() => <PathText value="/Users/test/Library/sloth-note.db" />, root);

    const button = root.querySelector("button")!;
    button.click();
    await Promise.resolve();

    expect(writeText).toHaveBeenCalledWith("/Users/test/Library/sloth-note.db");
    expect(button.getAttribute("aria-label")).toBe("Path copied");
  });
});
