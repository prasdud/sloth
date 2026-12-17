import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  order: [] as string[],
  applyWindowTheme: vi.fn(),
  render: vi.fn(),
}));

vi.mock("./app/App", () => ({ default: () => null }));
vi.mock("./app/theme", () => ({ applyWindowTheme: mocks.applyWindowTheme }));
vi.mock("solid-js/web", () => ({ render: mocks.render }));

describe("main startup", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("applies the default theme before the first render", async () => {
    document.body.innerHTML = '<div id="root"></div>';
    mocks.applyWindowTheme.mockImplementation(() => mocks.order.push("theme"));
    mocks.render.mockImplementation(() => {
      mocks.order.push("render");
      return () => {};
    });

    await import("./main");

    expect(mocks.applyWindowTheme).toHaveBeenCalledWith();
    expect(mocks.order).toEqual(["theme", "render"]);
  });
});
