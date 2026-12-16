import { describe, expect, it } from "vitest";

import {
  caretRectFromCoords,
  createVirtualReference,
  isRectVisibleInContainer,
  nextSlashIndex,
  revealScrollTop,
  selectionRectFromCoords,
} from "./presentation";

const coords = (left: number, right: number, top: number, bottom: number) => ({
  left,
  right,
  top,
  bottom,
});

describe("floating editor presentation", () => {
  it("builds a selection rect that spans the start and end coords", () => {
    const rect = selectionRectFromCoords(
      coords(120, 180, 40, 62),
      coords(80, 140, 70, 92),
    );

    expect(rect.left).toBe(80);
    expect(rect.right).toBe(180);
    expect(rect.top).toBe(40);
    expect(rect.bottom).toBe(92);
    expect(rect.width).toBe(100);
    expect(rect.height).toBe(52);
  });

  it("builds a caret anchor at the cursor line", () => {
    const rect = caretRectFromCoords(coords(32, 32, 10, 30));

    expect(rect.left).toBe(32);
    expect(rect.right).toBe(33);
    expect(rect.top).toBe(10);
    expect(rect.bottom).toBe(30);
  });

  it("treats anchors outside the scroll container or viewport as hidden", () => {
    const container = { top: 40, bottom: 600, left: 0, right: 800 };
    const viewport = { width: 800, height: 600 };

    expect(
      isRectVisibleInContainer(
        { top: 80, bottom: 102, left: 100, right: 200 },
        container,
        viewport,
      ),
    ).toBe(true);
    expect(
      isRectVisibleInContainer(
        { top: 10, bottom: 30, left: 100, right: 200 },
        container,
        viewport,
      ),
    ).toBe(false);
    expect(
      isRectVisibleInContainer(
        { top: 620, bottom: 640, left: 100, right: 200 },
        container,
        viewport,
      ),
    ).toBe(false);
    expect(
      isRectVisibleInContainer(
        { top: 80, bottom: 102, left: 820, right: 900 },
        container,
        viewport,
      ),
    ).toBe(false);
  });

  it("reveals a keyboard-highlighted slash item with the least scrolling", () => {
    expect(revealScrollTop(20, 100, 40, 64)).toBe(20);
    expect(revealScrollTop(20, 100, 4, 28)).toBe(4);
    expect(revealScrollTop(20, 100, 110, 134)).toBe(34);
    expect(revealScrollTop(0, 40, 50, 130)).toBe(50);
  });

  it("clamps slash keyboard navigation and handles empty results", () => {
    expect(nextSlashIndex(0, 1, 4)).toBe(1);
    expect(nextSlashIndex(3, 1, 4)).toBe(3);
    expect(nextSlashIndex(0, -1, 4)).toBe(0);
    expect(nextSlashIndex(2, -1, 4)).toBe(1);
    expect(nextSlashIndex(0, 1, 0)).toBe(0);
  });

  it("exposes a virtual reference with its scroll context", () => {
    const context = document.createElement("div");
    const rect = caretRectFromCoords(coords(5, 5, 10, 24));
    const reference = createVirtualReference(() => rect, context);

    expect(reference.contextElement).toBe(context);
    expect(reference.getBoundingClientRect().left).toBe(5);
    expect(reference.getBoundingClientRect().height).toBe(14);
  });
});
