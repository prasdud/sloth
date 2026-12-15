import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import { PrivacyNotice } from "./PrivacyNotice";

describe("PrivacyNotice", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mount(onConfirm = () => {}, onCancel = () => {}) {
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <PrivacyNotice
          provider="DeepSeek"
          baseUrl="https://api.deepseek.com"
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      ),
      root,
    );
    return root;
  }

  it("names the provider and base URL and says what leaves the Mac", () => {
    const root = mount();
    const text = root.textContent ?? "";
    expect(text).toContain("DeepSeek");
    expect(text).toContain("https://api.deepseek.com");
    expect(text).toContain("This page's title and the exact text of its blocks");
    expect(text).toContain("Nothing else leaves your Mac.");
  });

  it("calls onConfirm and onCancel from the dialog buttons", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const root = mount(onConfirm, onCancel);
    const buttons = root.querySelectorAll("button");

    buttons[1]?.click();
    expect(onConfirm).toHaveBeenCalledOnce();

    buttons[0]?.click();
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
