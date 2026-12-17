import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";

/** Shared 40px macOS titlebar. Leaves room for the native traffic lights. */
export function WorkspaceTitlebar(props: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSearch: () => void;
}) {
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
      <span class="select-none text-[13px] font-semibold tracking-tight text-ink">
        Sloth Note
      </span>

      <div class="ml-auto flex min-w-0 items-center">
        <Button
          variant="secondary"
          size="sm"
          class="[-webkit-app-region:no-drag] min-w-[148px] justify-between gap-2 bg-canvas px-2.5 font-normal text-ink-muted shadow-none hover:border-ink-muted/35 hover:bg-surface hover:text-ink sm:min-w-[184px]"
          onClick={props.onSearch}
          title="Search pages (⌘K)"
          aria-label="Search pages (⌘K)"
        >
          <span class="flex items-center gap-1.5">
            <Icon name="search" size={14} />
            <span>Search</span>
          </span>
          <kbd class="rounded border border-line bg-surface px-1.5 py-0.5 font-sans text-[10px] leading-none text-ink-muted">
            ⌘K
          </kbd>
        </Button>
      </div>
    </header>
  );
}
