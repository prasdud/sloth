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
        variant="ghost"
        size="sm"
        class="[-webkit-app-region:no-drag] -ml-1 !size-7 !px-0"
        onClick={props.onToggleSidebar}
        title={props.sidebarOpen ? "Hide sidebar (⌘\\)" : "Show sidebar (⌘\\)"}
        aria-label={props.sidebarOpen ? "Hide sidebar" : "Show sidebar"}
        aria-pressed={props.sidebarOpen}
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
          class="[-webkit-app-region:no-drag] gap-2 px-2.5"
          onClick={props.onSearch}
          title="Search pages (⌘K)"
          aria-label="Search pages (⌘K)"
        >
          <Icon name="search" size={14} />
          <span>Search</span>
          <kbd class="ml-1 rounded border border-line bg-canvas px-1.5 py-0.5 font-sans text-[10px] leading-none text-ink-muted">
            ⌘K
          </kbd>
        </Button>
      </div>
    </header>
  );
}
