import { For, Show } from "solid-js";

import type { ActivePanel } from "../pages/PageView";
import { compactBreadcrumbs, type BreadcrumbItem } from "../pages/tree";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";

export interface TitlebarPageControls {
  activePanel: ActivePanel | null;
  focusMode: boolean;
  reviewReason: string | null;
  refactorReason: string | null;
  onTogglePanel: (panel: ActivePanel) => void;
  onToggleFocus: () => void;
}

/** Shared 40px workspace toolbar below the native system title bar. */
export function WorkspaceTitlebar(props: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSearch: () => void;
  breadcrumbs?: BreadcrumbItem[];
  onSelectPage?: (id: string) => void;
  pageControls?: TitlebarPageControls;
}) {
  const activeClass = (open: boolean) => (open ? "!bg-accent/12 !text-ink" : "");
  const segments = () => compactBreadcrumbs(props.breadcrumbs ?? []);

  return (
    <header class="titlebar-drag flex h-10 shrink-0 items-center gap-2 border-b border-line bg-surface/60 px-3">
      <Button
        id="pages-sidebar-toggle"
        variant="ghost"
        size="sm"
        class={`[-webkit-app-region:no-drag] !size-7 !px-0 ${
          props.sidebarOpen ? "!text-ink" : "!text-ink-muted"
        }`}
        onClick={props.onToggleSidebar}
        title={props.sidebarOpen ? "Hide sidebar (⌘\\)" : "Show sidebar (⌘\\)"}
        aria-label={props.sidebarOpen ? "Hide sidebar" : "Show sidebar"}
        aria-controls="pages-sidebar"
        aria-expanded={props.sidebarOpen}
      >
        <Icon name="sidebar" size={16} />
      </Button>
      <Show when={segments().length > 0}>
        <nav
          class="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden text-[13px]"
          aria-label="Breadcrumb"
        >
          <For each={segments()}>
            {(segment, index) => (
              <>
                <Show when={index() > 0}>
                  <Icon
                    name="chevron-right"
                    size={12}
                    class="shrink-0 text-ink-muted/60"
                  />
                </Show>
                <Show
                  when={segment.kind === "page" ? segment : null}
                  fallback={
                    <span
                      class="shrink-0 select-none px-1 text-xs text-ink-muted"
                      title={
                        segment.kind === "ellipsis"
                          ? segment.hidden.map((item) => item.title).join(" / ")
                          : undefined
                      }
                      aria-label={
                        segment.kind === "ellipsis"
                          ? `Hidden parent pages: ${segment.hidden.map((item) => item.title).join(", ")}`
                          : undefined
                      }
                    >
                      …
                    </span>
                  }
                >
                  {(item) => (
                    <Show
                      when={!item().current && props.onSelectPage}
                      fallback={
                        <span
                          class={`max-w-[11rem] truncate px-1 ${
                            item().current ? "font-medium text-ink" : "text-ink-muted"
                          }`}
                          aria-current={item().current ? "page" : undefined}
                          title={item().title}
                        >
                          {item().title}
                        </span>
                      }
                    >
                      <button
                        type="button"
                        class="[-webkit-app-region:no-drag] max-w-[9.5rem] truncate rounded-md px-1.5 py-0.5 text-ink-muted transition-colors hover:bg-line/45 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                        title={item().title}
                        onClick={() => props.onSelectPage?.(item().id)}
                      >
                        {item().title}
                      </button>
                    </Show>
                  )}
                </Show>
              </>
            )}
          </For>
        </nav>
      </Show>

      <div class="ml-auto flex shrink-0 items-center gap-1">
        <Show when={props.pageControls}>
          {(controls) => (
            <>
              <Button
                variant="ghost"
                size="sm"
                class={`[-webkit-app-region:no-drag] ${activeClass(controls().activePanel === "refactor")}`}
                title={controls().refactorReason ?? "Refactor (⌘⇧F)"}
                aria-label="Refactor"
                aria-disabled={controls().refactorReason !== null}
                aria-expanded={controls().activePanel === "refactor"}
                disabled={controls().refactorReason !== null}
                onClick={() => controls().onTogglePanel("refactor")}
              >
                <Icon name="refactor" size={14} />
                <span class="hidden md:inline">Refactor</span>
              </Button>

              <Button
                variant="ghost"
                size="sm"
                class={`[-webkit-app-region:no-drag] ${activeClass(controls().activePanel === "review")}`}
                title={controls().reviewReason ?? "Review (⌘⇧R)"}
                aria-label="Review"
                aria-disabled={controls().reviewReason !== null}
                aria-expanded={controls().activePanel === "review"}
                disabled={controls().reviewReason !== null}
                onClick={() => controls().onTogglePanel("review")}
              >
                <Icon name="review" size={14} />
                <span class="hidden md:inline">Review</span>
              </Button>

              <Button
                variant="ghost"
                size="sm"
                class={`[-webkit-app-region:no-drag] ${activeClass(controls().activePanel === "history")}`}
                title="Version history"
                aria-label="History"
                aria-expanded={controls().activePanel === "history"}
                onClick={() => controls().onTogglePanel("history")}
              >
                <Icon name="history" size={14} />
                <span class="hidden md:inline">History</span>
              </Button>

              <Button
                variant="ghost"
                size="sm"
                class={`[-webkit-app-region:no-drag] ${activeClass(controls().focusMode)}`}
                title="Focus mode: dim everything but the current block"
                aria-label="Focus"
                aria-pressed={controls().focusMode}
                onClick={controls().onToggleFocus}
              >
                <Icon name="focus" size={14} />
                <span class="hidden md:inline">Focus</span>
              </Button>
            </>
          )}
        </Show>

        <Button
          variant="ghost"
          size="sm"
          class="[-webkit-app-region:no-drag] !size-7 !px-0"
          onClick={props.onSearch}
          title="Search pages (⌘K)"
          aria-label="Search pages (⌘K)"
        >
          <Icon name="search" size={16} />
        </Button>
      </div>
    </header>
  );
}
