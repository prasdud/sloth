import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import type { BreadcrumbItem } from "../pages/tree";
import { WorkspaceTitlebar, type TitlebarPageControls } from "./WorkspaceTitlebar";

describe("WorkspaceTitlebar", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mount(
    sidebarOpen = true,
    pageControls?: TitlebarPageControls,
    breadcrumbs?: BreadcrumbItem[],
  ) {
    const onToggleSidebar = vi.fn();
    const onSearch = vi.fn();
    const onSelectPage = vi.fn();
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <WorkspaceTitlebar
          sidebarOpen={sidebarOpen}
          onToggleSidebar={onToggleSidebar}
          onSearch={onSearch}
          breadcrumbs={breadcrumbs}
          onSelectPage={onSelectPage}
          pageControls={pageControls}
        />
      ),
      root,
    );
    return { root, onToggleSidebar, onSearch, onSelectPage };
  }

  it("renders a 40px workspace toolbar below the native system titlebar", () => {
    const { root } = mount();
    const header = root.querySelector("header");
    expect(header?.classList.contains("titlebar-drag")).toBe(true);
    expect(header?.classList.contains("h-10")).toBe(true);
    expect(header?.classList.contains("px-3")).toBe(true);
    expect(header?.classList.contains("pl-[76px]")).toBe(false);
    expect(header?.textContent).not.toContain("Sloth Note");
  });

  it("offers sidebar toggle and a labeled search button with icon and shortcut", () => {
    const { root, onToggleSidebar, onSearch } = mount(true);
    const toggle = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Hide sidebar"]',
    );
    expect(toggle).toBeTruthy();
    expect(toggle?.id).toBe("pages-sidebar-toggle");
    expect(toggle?.getAttribute("aria-controls")).toBe("pages-sidebar");
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    expect(toggle?.classList.contains("[-webkit-app-region:no-drag]")).toBe(true);
    toggle?.click();
    expect(onToggleSidebar).toHaveBeenCalledOnce();

    const search = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Search pages (⌘K)"]',
    );
    expect(search).toBeTruthy();
    expect(search?.querySelector("svg")).toBeTruthy();
    expect(search?.textContent?.trim()).toBe("");
    search?.click();
    expect(onSearch).toHaveBeenCalledOnce();
  });

  it("labels the toggle for the next sidebar state", () => {
    const { root } = mount(false);
    const toggle = root.querySelector('button[aria-label="Show sidebar"]');
    expect(toggle).toBeTruthy();
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  });

  it("renders Refactor, Review, History, and Focus controls without save text", () => {
    const onTogglePanel = vi.fn();
    const onToggleFocus = vi.fn();
    const { root } = mount(true, {
      activePanel: "review",
      focusMode: true,
      reviewReason: null,
      refactorReason: "Add an API key in Settings first.",
      onTogglePanel,
      onToggleFocus,
    });

    const refactor = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Refactor"]',
    )!;
    const review = root.querySelector<HTMLButtonElement>('button[aria-label="Review"]')!;
    const history = root.querySelector<HTMLButtonElement>(
      'button[aria-label="History"]',
    )!;
    const focus = root.querySelector<HTMLButtonElement>('button[aria-label="Focus"]')!;

    expect(refactor.disabled).toBe(true);
    expect(refactor.title).toBe("Add an API key in Settings first.");
    expect(review.getAttribute("aria-expanded")).toBe("true");
    expect(history.getAttribute("aria-expanded")).toBe("false");
    expect(focus.getAttribute("aria-pressed")).toBe("true");

    review.click();
    history.click();
    focus.click();
    expect(onTogglePanel).toHaveBeenNthCalledWith(1, "review");
    expect(onTogglePanel).toHaveBeenNthCalledWith(2, "history");
    expect(onToggleFocus).toHaveBeenCalledOnce();

    expect(root.textContent).not.toContain("Saved");
    expect(root.textContent).not.toContain("Unsaved");
  });

  it("replaces Sloth Note with clickable breadcrumbs and collapses deep paths to first 2 and last 2", () => {
    const trail = [
      { id: "p1", title: "Root" },
      { id: "p2", title: "Area" },
      { id: "p3", title: "Topic" },
      { id: "p4", title: "Subtopic" },
      { id: "p5", title: "Section" },
      { id: "p6", title: "Current" },
    ];
    const { root, onSelectPage } = mount(true, undefined, trail);

    expect(root.textContent).not.toContain("Sloth Note");
    const nav = root.querySelector('nav[aria-label="Breadcrumb"]')!;
    expect(nav).toBeTruthy();

    const buttons = Array.from(nav.querySelectorAll("button"));
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Root",
      "Area",
      "Section",
    ]);

    const ellipsis = Array.from(nav.querySelectorAll("span")).find(
      (element) => element.textContent === "…",
    );
    expect(ellipsis?.title).toBe("Topic / Subtopic");

    const current = nav.querySelector('[aria-current="page"]');
    expect(current?.textContent).toBe("Current");

    buttons[1]!.click();
    expect(onSelectPage).toHaveBeenCalledWith("p2");
  });
});
