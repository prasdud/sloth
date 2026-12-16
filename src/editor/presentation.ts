import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
  size,
  type Placement,
  type ReferenceElement,
  type VirtualElement,
} from "@floating-ui/dom";

export interface RectLike {
  top: number;
  right: number;
  bottom: number;
  left: number;
  width: number;
  height: number;
}

export interface CoordsLike {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface FloatingAttachment {
  update: () => void;
  destroy: () => void;
}

export interface FloatingOptions {
  reference: ReferenceElement;
  floating: HTMLElement;
  placement: Placement;
  fallbackPlacements?: Placement[];
  gap?: number;
  padding?: number;
  maxWidth?: number;
  maxHeight?: number;
  isVisible?: () => boolean;
  onPosition?: (placement: Placement) => void;
}

function makeRect(left: number, top: number, right: number, bottom: number): DOMRect {
  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);
  const rect = {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({
      x: left,
      y: top,
      left,
      top,
      right: left + width,
      bottom: top + height,
      width,
      height,
    }),
  };
  return rect as DOMRect;
}

/** Bounding rect of a non-empty ProseMirror selection, in viewport coords. */
export function selectionRectFromCoords(start: CoordsLike, end: CoordsLike): DOMRect {
  return makeRect(
    Math.min(start.left, end.left),
    Math.min(start.top, end.top),
    Math.max(start.right, end.right),
    Math.max(start.bottom, end.bottom),
  );
}

/** Small anchor rect for a collapsed cursor so menus can align to its line. */
export function caretRectFromCoords(coords: CoordsLike): DOMRect {
  return makeRect(coords.left, coords.top, coords.left + 1, coords.bottom);
}

/**
 * Whether an anchor rect is inside both its scroll container and the visual
 * viewport. Floating surfaces hide themselves when this is false so scrolling
 * cannot leave toolbar chrome detached over unrelated content.
 */
export function isRectVisibleInContainer(
  rect: Pick<RectLike, "top" | "right" | "bottom" | "left">,
  container: Pick<RectLike, "top" | "right" | "bottom" | "left">,
  viewport: ViewportSize,
): boolean {
  const top = Math.max(container.top, 0);
  const bottom = Math.min(container.bottom, viewport.height);
  const left = Math.max(container.left, 0);
  const right = Math.min(container.right, viewport.width);
  if (bottom <= top || right <= left) return false;

  return rect.bottom > top && rect.top < bottom && rect.right > left && rect.left < right;
}

/** Next scrollTop that reveals a list item inside an overflow-y menu. */
export function revealScrollTop(
  scrollTop: number,
  viewportHeight: number,
  itemTop: number,
  itemBottom: number,
): number {
  if (itemTop < scrollTop) return itemTop;
  if (itemBottom > scrollTop + viewportHeight) {
    if (itemBottom - itemTop > viewportHeight) return itemTop;
    return itemBottom - viewportHeight;
  }
  return scrollTop;
}

/** Clamped keyboard navigation for the slash menu. */
export function nextSlashIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(current + delta, count - 1));
}

/** Wraps a dynamic rect as a Floating UI virtual reference. */
export function createVirtualReference(
  getRect: () => DOMRect,
  contextElement?: Element,
): VirtualElement {
  return {
    contextElement,
    getBoundingClientRect: getRect,
  };
}

/**
 * Attaches a fixed-position Floating UI surface to a reference with
 * offset/flip/shift clamping, size caps, and autoUpdate cleanup.
 */
export function attachFloating(options: FloatingOptions): FloatingAttachment {
  const {
    reference,
    floating,
    placement,
    fallbackPlacements,
    gap = 8,
    padding = 8,
    maxWidth,
    maxHeight,
    isVisible,
    onPosition,
  } = options;

  let destroyed = false;
  let request = 0;

  floating.style.position = "fixed";
  floating.style.visibility = "hidden";

  const update = () => {
    const current = ++request;
    void computePosition(reference, floating, {
      strategy: "fixed",
      placement,
      middleware: [
        offset(gap),
        flip({ padding, fallbackPlacements }),
        shift({ padding, crossAxis: true }),
        size({
          padding,
          apply({ availableWidth, availableHeight, elements }) {
            const width =
              maxWidth === undefined
                ? availableWidth
                : Math.min(maxWidth, availableWidth);
            const height =
              maxHeight === undefined
                ? availableHeight
                : Math.min(maxHeight, availableHeight);
            elements.floating.style.maxWidth = `${Math.max(0, Math.floor(width))}px`;
            elements.floating.style.maxHeight = `${Math.max(0, Math.floor(height))}px`;
          },
        }),
      ],
    })
      .then(({ x, y, placement: resolved }) => {
        if (destroyed || current !== request) return;
        floating.style.left = `${Math.round(x)}px`;
        floating.style.top = `${Math.round(y)}px`;
        floating.dataset.placement = resolved;
        const visible = isVisible ? isVisible() : true;
        floating.dataset.hidden = visible ? "false" : "true";
        floating.style.visibility = visible ? "visible" : "hidden";
        floating.style.pointerEvents = visible ? "" : "none";
        onPosition?.(resolved);
      })
      .catch(() => {
        if (destroyed) return;
        floating.style.visibility = "hidden";
      });
  };

  const cleanup = autoUpdate(reference, floating, update, {
    ancestorScroll: true,
    ancestorResize: true,
    elementResize: true,
    layoutShift: true,
  });

  return {
    update,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cleanup();
    },
  };
}
