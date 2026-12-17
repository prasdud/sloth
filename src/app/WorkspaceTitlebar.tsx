import { Show } from "solid-js";

import type { ActivePanel } from "../pages/PageView";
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

/** Shared 40px macOS titlebar. Leaves room for the native traffic lights. */
export function WorkspaceTitlebar(props: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSearch: () => void;
  pageControls?: TitlebarPageControls;
}) {
  const activeClass = (open: boolean) => (open ? "!bg-accent/12 !text-ink" : "");

  return (
    <header class="titlebar-drag flex h-10 shrink-0 items-center gap-2 border-b border-line bg-surface/60 pl-[76px] pr-3">
      <Button
        id="pages-sidebar-toggle"
        variant="ghost"
        size="sm"
        class={`[-webkit-app-region:no-drag] -ml-1 !size-7 !px-0 ${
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
      <span class="select-none whitespace-nowrap text-[13px] font-semibold tracking-tight text-ink">
        Sloth Note
      </span>

      <div class="ml-auto flex min-w-0 items-center gap-1">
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
