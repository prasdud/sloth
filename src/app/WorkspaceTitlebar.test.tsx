import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "solid-js/web";

import { WorkspaceTitlebar } from "./WorkspaceTitlebar";

describe("WorkspaceTitlebar", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = "";
  });

  function mount(sidebarOpen = true) {
    const onToggleSidebar = vi.fn();
    const onSearch = vi.fn();
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <WorkspaceTitlebar
          sidebarOpen={sidebarOpen}
          onToggleSidebar={onToggleSidebar}
          onSearch={onSearch}
        />
      ),
      root,
    );
    return { root, onToggleSidebar, onSearch };
  }

  it("renders one 40px draggable titlebar with traffic-light space and brand", () => {
    const { root } = mount();
    const header = root.querySelector("header");
    expect(header?.classList.contains("titlebar-drag")).toBe(true);
    expect(header?.classList.contains("h-10")).toBe(true);
    expect(header?.classList.contains("pl-[76px]")).toBe(true);
    expect(header?.textContent).toContain("Sloth Note");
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
    expect(search?.textContent).toContain("Search");
    expect(search?.textContent).toContain("⌘K");
    search?.click();
    expect(onSearch).toHaveBeenCalledOnce();
  });

  it("labels the toggle for the next sidebar state", () => {
    const { root } = mount(false);
    const toggle = root.querySelector('button[aria-label="Show sidebar"]');
    expect(toggle).toBeTruthy();
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  });
});
