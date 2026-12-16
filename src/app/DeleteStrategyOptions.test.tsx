import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import type { DeleteStrategy } from "../lib/ipc";
import { DeleteStrategyOptions } from "./DeleteStrategyOptions";

describe("DeleteStrategyOptions", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mount(strategy: DeleteStrategy = "move_children_up") {
    const onChange = vi.fn();
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => <DeleteStrategyOptions strategy={strategy} onChange={onChange} />,
      root,
    );
    return { root, onChange };
  }

  it("marks the active strategy with a visible radio check", () => {
    const { root } = mount("move_children_up");
    const options = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    expect(options).toHaveLength(2);
    expect(options[0]?.getAttribute("aria-checked")).toBe("true");
    expect(options[0]?.classList.contains("border-accent")).toBe(true);
    expect(options[0]?.querySelector("svg")).toBeTruthy();
    expect(options[1]?.getAttribute("aria-checked")).toBe("false");
    expect(options[1]?.querySelector("svg")).toBeNull();
  });

  it("reports the chosen strategy", () => {
    const { root, onChange } = mount("move_children_up");
    const options = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    options[1]?.click();
    expect(onChange).toHaveBeenCalledWith("delete_subtree");
  });
});
