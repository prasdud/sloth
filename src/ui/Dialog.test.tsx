import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";
import { Dialog } from "./Dialog";

describe("Dialog", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mountDialog(onClose: () => void = () => {}) {
    const opener = document.createElement("button");
    opener.textContent = "Open";
    document.body.append(opener);
    opener.focus();

    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <Dialog title="Test" onClose={onClose}>
          <button type="button">Cancel</button>
          <button type="button">Confirm</button>
        </Dialog>
      ),
      root,
    );

    return {
      opener,
      cancel: root.querySelectorAll("button")[0]!,
      confirm: root.querySelectorAll("button")[1]!,
    };
  }

  it("focuses the first focusable element on mount", () => {
    const { cancel } = mountDialog();
    expect(document.activeElement).toBe(cancel);
  });

  it("traps Tab and Shift+Tab within the dialog", () => {
    const { cancel, confirm } = mountDialog();
    confirm.focus();
    confirm.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    expect(document.activeElement).toBe(cancel);

    cancel.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true }),
    );
    expect(document.activeElement).toBe(confirm);
  });

  it("calls onClose on Escape", () => {
    const onClose = vi.fn();
    const { cancel } = mountDialog(onClose);
    cancel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("restores focus to the opener on unmount", () => {
    const { opener } = mountDialog();
    dispose?.();
    dispose = undefined;
    expect(document.activeElement).toBe(opener);
  });
});
