import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PageSummary } from "../lib/ipc";
import { Sidebar } from "./Sidebar";
import type { PagesStore } from "./store";

function summary(overrides: Partial<PageSummary> & { id: string }): PageSummary {
  return {
    parentId: null,
    position: "V",
    title: overrides.id,
    createdAt: "2026-12-04T00:00:00Z",
    updatedAt: "2026-12-04T00:00:00Z",
    deletedAt: null,
    ...overrides,
  };
}

const ALPHA = summary({ id: "a", title: "Alpha", position: "V" });
const BETA = summary({ id: "b", title: "Beta", parentId: "a", position: "V" });
const GAMMA = summary({ id: "c", title: "Gamma", position: "W" });

function createFakeStore(
  options: {
    showTrash?: boolean;
    trash?: PageSummary[];
    renameRejects?: boolean;
  } = {},
) {
  const [pages] = createSignal<PageSummary[]>([ALPHA, BETA, GAMMA]);
  const [trash] = createSignal<PageSummary[]>(options.trash ?? []);
  const [expanded] = createSignal<Set<string>>(new Set(["a"]));
  const [selectedId] = createSignal<string | null>("a");
  const [showTrash, setShowTrash] = createSignal(options.showTrash ?? false);

  const store = {
    pages,
    trash,
    expanded,
    selectedId,
    showTrash,
    setShowTrash: vi.fn((value: boolean) => setShowTrash(value)),
    toggleExpand: vi.fn(),
    select: vi.fn(async () => {}),
    createPage: vi.fn(async () => {}),
    renameInTree: vi.fn(async () => {
      if (options.renameRejects) {
        throw { code: "disk", message: "disk full" };
      }
    }),
    duplicatePage: vi.fn(async () => {}),
    movePage: vi.fn(async () => {}),
    restorePage: vi.fn(async () => {}),
    purgePage: vi.fn(async () => {}),
    refresh: vi.fn(async () => {}),
    expand: vi.fn(),
  };

  return {
    store: store as unknown as PagesStore,
    spies: store,
  };
}

describe("Sidebar", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mount(
    options: Parameters<typeof createFakeStore>[0] = {},
    handlers: {
      onDeleteRequest?: (page: PageSummary) => void;
      onOpenSettings?: () => void;
    } = {},
    open: () => boolean = () => true,
  ) {
    const fake = createFakeStore(options);
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <Sidebar
          store={fake.store}
          open={open()}
          onQuickSwitcher={() => {}}
          onDeleteRequest={handlers.onDeleteRequest ?? (() => {})}
          onOpenSettings={handlers.onOpenSettings ?? (() => {})}
        />
      ),
      root,
    );
    return { root, ...fake };
  }

  it("renders no internal titlebar or brand header", () => {
    const { root } = mount();
    expect(root.textContent).not.toContain("Sloth Note");
    expect(root.textContent).not.toContain("⌘K");
    expect(root.querySelector(".titlebar-drag")).toBeNull();
    expect(root.querySelector('[role="tree"]')).not.toBeNull();
    expect(root.querySelector("aside")?.className).not.toContain("h-10");
  });

  it("starts at 240px and resizes with the keyboard within bounds", () => {
    const { root } = mount();
    const aside = root.querySelector("aside")!;
    expect(aside.style.width).toBe("240px");

    const handle = root.querySelector<HTMLElement>('[role="separator"]')!;
    handle.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    expect(aside.style.width).toBe("248px");

    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    expect(aside.style.width).toBe("208px");

    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(aside.style.width).toBe("320px");
  });

  it("keeps the same sidebar mounted while closing and reopens at its resized width", () => {
    const [open, setOpen] = createSignal(true);
    const { root } = mount({}, {}, open);
    const aside = root.querySelector<HTMLElement>("aside")!;
    const handle = root.querySelector<HTMLElement>('[role="separator"]')!;

    handle.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    expect(aside.style.width).toBe("248px");
    expect(aside.dataset["open"]).toBe("true");
    expect(aside.hasAttribute("aria-hidden")).toBe(false);
    expect(aside.inert).toBe(false);

    const trigger = root.querySelector<HTMLButtonElement>(
      '[role="treeitem"] button[aria-label="Page actions"]',
    )!;
    trigger.click();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();

    setOpen(false);
    expect(root.querySelector("aside")).toBe(aside);
    expect(aside.style.width).toBe("0px");
    expect(aside.classList.contains("justify-end")).toBe(true);
    expect(aside.querySelector<HTMLElement>(".sidebar-contents")?.style.width).toBe(
      "248px",
    );
    expect(aside.dataset["open"]).toBe("false");
    expect(aside.getAttribute("aria-hidden")).toBe("true");
    expect(aside.inert).toBe(true);
    expect(aside.classList.contains("pointer-events-none")).toBe(true);
    expect(document.querySelector('[role="menu"]')).toBeNull();

    setOpen(true);
    expect(root.querySelector("aside")).toBe(aside);
    expect(aside.style.width).toBe("248px");
    expect(aside.dataset["open"]).toBe("true");
    expect(aside.hasAttribute("aria-hidden")).toBe(false);
    expect(aside.inert).toBe(false);
    expect(aside.classList.contains("pointer-events-none")).toBe(false);
  });

  it("disables width easing while pointer-resizing the sidebar", () => {
    const { root } = mount();
    const aside = root.querySelector<HTMLElement>("aside")!;
    const handle = root.querySelector<HTMLElement>('[role="separator"]')!;
    expect(aside.dataset["resizing"]).toBe("false");

    handle.dispatchEvent(
      new MouseEvent("pointerdown", {
        bubbles: true,
        clientX: 240,
      }) as unknown as PointerEvent,
    );
    expect(aside.dataset["resizing"]).toBe("true");
    expect(document.body.style.cursor).toBe("col-resize");
    expect(document.body.classList.contains("select-none")).toBe(true);

    handle.dispatchEvent(
      new MouseEvent("pointermove", {
        bubbles: true,
        clientX: 280,
      }) as unknown as PointerEvent,
    );
    expect(aside.style.width).toBe("280px");

    handle.dispatchEvent(
      new MouseEvent("pointerup", {
        bubbles: true,
        clientX: 280,
      }) as unknown as PointerEvent,
    );
    expect(aside.dataset["resizing"]).toBe("false");
    expect(document.body.style.cursor).toBe("");
    expect(document.body.classList.contains("select-none")).toBe(false);
  });

  it("keeps a stable footer with icon-only actions and Trash active state", () => {
    const { root, spies } = mount({}, { onOpenSettings: vi.fn() });
    const footer = root.querySelector("footer")!;
    expect(footer.textContent).toContain("New page");

    const actions = Array.from(
      footer.querySelectorAll<HTMLButtonElement>(".grid-cols-4 > button"),
    );
    expect(actions).toHaveLength(4);
    expect(actions.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Import Markdown",
      "Export the library as Markdown",
      "Trash",
      "Settings",
    ]);
    for (const button of actions) {
      expect(button.textContent?.trim()).toBe("");
      expect(button.querySelector("svg")?.getAttribute("width")).toBe("16");
    }

    const trashButton = footer.querySelector<HTMLButtonElement>(
      'button[aria-label="Trash"]',
    )!;
    expect(trashButton.getAttribute("aria-pressed")).toBe("false");
    trashButton.click();
    expect(spies.setShowTrash).toHaveBeenCalledWith(true);
    expect(trashButton.getAttribute("aria-pressed")).toBe("true");
  });

  it("opens the action menu with focus, arrow keys, Escape, and focus return", async () => {
    const { root, spies } = mount();
    const trigger = root.querySelector<HTMLButtonElement>(
      '[role="treeitem"] button[aria-label="Page actions"]',
    )!;
    trigger.click();

    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu).not.toBeNull();
    expect(menu.querySelector('[role="separator"]')).not.toBeNull();
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    );
    expect(items.map((item) => item.textContent)).toEqual([
      "New child page",
      "Rename",
      "Duplicate",
      "Export…",
      "Delete…",
    ]);
    expect(document.activeElement).toBe(items[0]);

    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(items[1]);

    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(items[0]);

    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    trigger.click();
    const duplicate = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ).find((item) => item.textContent === "Duplicate")!;
    duplicate.click();
    expect(spies.duplicatePage).toHaveBeenCalledWith("a");
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it("dismisses the action menu on an outside pointer press", () => {
    const { root, spies } = mount();
    const trigger = root.querySelector<HTMLButtonElement>(
      '[role="treeitem"] button[aria-label="Page actions"]',
    )!;
    trigger.click();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();

    document.body.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true }) as unknown as PointerEvent,
    );
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(spies.duplicatePage).not.toHaveBeenCalled();
  });

  it("renames inline with autofocus, selection, commit, and cancel", async () => {
    const { root, spies } = mount();
    const row = root.querySelector<HTMLElement>('[role="treeitem"]')!;
    row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));

    const input = root.querySelector<HTMLInputElement>(
      'input[aria-label="Rename page"]',
    )!;
    await Promise.resolve();
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe("Alpha".length);

    input.value = "  Renamed  ";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(spies.renameInTree).toHaveBeenCalledWith("a", "Renamed");
    expect(root.querySelector('input[aria-label="Rename page"]')).toBeNull();

    row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const again = root.querySelector<HTMLInputElement>(
      'input[aria-label="Rename page"]',
    )!;
    await Promise.resolve();
    again.value = "Nope";
    again.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(spies.renameInTree).toHaveBeenCalledTimes(1);
    expect(root.querySelector('input[aria-label="Rename page"]')).toBeNull();
  });

  it("shows a dismissible danger notice when rename fails", async () => {
    const { root } = mount({ renameRejects: true });
    const row = root.querySelector<HTMLElement>('[role="treeitem"]')!;
    row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = root.querySelector<HTMLInputElement>(
      'input[aria-label="Rename page"]',
    )!;
    input.value = "Broken";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

    await Promise.resolve();
    await Promise.resolve();
    const notice = root.querySelector<HTMLElement>('[role="alert"]')!;
    expect(notice.textContent).toContain("Rename failed: disk full");
    root.querySelector<HTMLButtonElement>('button[aria-label="Dismiss notice"]')!.click();
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it("renders trash with back action, restore, and purge confirmation", async () => {
    const { root, spies } = mount({
      showTrash: true,
      trash: [summary({ id: "t", title: "Old draft", deletedAt: "2026-12-05" })],
    });

    expect(root.textContent).toContain("Trash");

    const restore = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Restore Old draft"]',
    )!;
    restore.click();
    await Promise.resolve();
    expect(spies.restorePage).toHaveBeenCalledWith("t");

    const deleteButton = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Delete Old draft permanently"]',
    )!;
    deleteButton.click();
    expect(spies.purgePage).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Delete page permanently?",
    );

    const confirm = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((button) => button.textContent === "Delete forever")!;
    confirm.click();
    await Promise.resolve();
    expect(spies.purgePage).toHaveBeenCalledWith("t");

    const back = Array.from(root.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Back"),
    )!;
    back.click();
    expect(spies.setShowTrash).toHaveBeenCalledWith(false);
  });

  it("cancels a permanent purge without calling purgePage", () => {
    const { root, spies } = mount({
      showTrash: true,
      trash: [summary({ id: "t", title: "Old draft", deletedAt: "2026-12-05" })],
    });
    root
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Delete Old draft permanently"]',
      )!
      .click();
    const cancel = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((button) => button.textContent === "Cancel")!;
    cancel.click();
    expect(spies.purgePage).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("shows an empty state in an empty trash", () => {
    const { root } = mount({ showTrash: true, trash: [] });
    expect(root.textContent).toContain("Trash is empty");
  });
});
