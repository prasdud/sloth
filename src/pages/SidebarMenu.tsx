import { autoUpdate, computePosition, flip, offset, shift, size } from "@floating-ui/dom";
import { createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";

import { Icon, type IconName } from "../ui/Icon";

export interface SidebarMenuItem {
  label: string;
  icon: IconName;
  danger?: boolean;
  onSelect: () => void;
}

/**
 * Page action menu rendered into a body portal with fixed placement, so it is
 * never clipped by the tree's scroll container. Listeners only exist while the
 * menu is open.
 */
export function SidebarMenu(props: {
  anchor: HTMLElement;
  items: SidebarMenuItem[];
  onClose: () => void;
}) {
  const [menuEl, setMenuEl] = createSignal<HTMLDivElement>();
  const itemEls: HTMLButtonElement[] = [];
  const anchor = props.anchor;
  let restoreFocus = true;

  const focusItem = (index: number) => {
    const count = itemEls.length;
    if (count === 0) return;
    const next = ((index % count) + count) % count;
    itemEls[next]?.focus();
  };

  createEffect(() => {
    const menu = menuEl();
    if (!menu) return;

    const update = () => {
      void computePosition(anchor, menu, {
        placement: "bottom-end",
        strategy: "fixed",
        middleware: [
          offset(4),
          flip({ padding: 8 }),
          shift({ padding: 8 }),
          size({
            padding: 8,
            apply({ availableHeight, elements }) {
              elements.floating.style.maxHeight = `${Math.max(
                120,
                Math.min(availableHeight, 320),
              )}px`;
            },
          }),
        ],
      }).then(({ x, y }) => {
        menu.style.left = `${x}px`;
        menu.style.top = `${y}px`;
      });
    };

    const cleanup = autoUpdate(anchor, menu, update, { animationFrame: false });

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menu.contains(target) || anchor.contains(target)) return;
      // Don't steal focus from whatever the user clicked outside.
      restoreFocus = false;
      props.onClose();
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    onCleanup(() => {
      cleanup();
      document.removeEventListener("pointerdown", onPointerDown, true);
    });
  });

  onMount(() => {
    const preferred = itemEls.find((item) => !item.disabled) ?? itemEls[0];
    preferred?.focus();
  });

  onCleanup(() => {
    if (restoreFocus && anchor.isConnected) anchor.focus();
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      props.onClose();
      return;
    }

    if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      props.onClose();
      return;
    }

    const current = itemEls.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      focusItem(current + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      focusItem(current - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      focusItem(0);
    } else if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      focusItem(itemEls.length - 1);
    }
  };

  return (
    <Portal>
      <div
        ref={setMenuEl}
        class="fixed left-0 top-0 z-50 w-44 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-lg"
        role="menu"
        aria-label="Page actions"
        onKeyDown={onKeyDown}
        onClick={(event) => event.stopPropagation()}
        onContextMenu={(event) => event.preventDefault()}
      >
        <For each={props.items}>
          {(item, index) => (
            <>
              <Show when={item.danger && index() > 0}>
                <div class="my-1 border-t border-line/70" role="separator" />
              </Show>
              <button
                ref={(element) => {
                  itemEls[index()] = element;
                }}
                type="button"
                class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs outline-none transition-colors focus-visible:outline-none"
                classList={{
                  "text-danger hover:bg-danger/10 focus-visible:bg-danger/12":
                    item.danger,
                  "text-ink hover:bg-line/50 focus-visible:bg-line/60": !item.danger,
                }}
                role="menuitem"
                tabIndex={-1}
                onClick={item.onSelect}
              >
                <Icon name={item.icon} size={14} />
                <span class="min-w-0 flex-1 truncate">{item.label}</span>
              </button>
            </>
          )}
        </For>
      </div>
    </Portal>
  );
}
