import { afterEach, describe, expect, it } from "vitest";
import { render } from "solid-js/web";

import { Modal } from "./Modal";

describe("Modal", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  it("honours an explicit initial-focus target", () => {
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <Modal label="Test modal" onClose={() => {}}>
          <button type="button">First</button>
          <input data-autofocus aria-label="Search" />
        </Modal>
      ),
      root,
    );

    expect(document.activeElement).toBe(root.querySelector("input"));
    expect(root.querySelector(".modal-overlay")?.className).toContain("bg-scrim");
    expect(root.querySelector(".modal-overlay")?.className).not.toContain("bg-black/30");
  });
});
