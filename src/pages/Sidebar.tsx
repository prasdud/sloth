import {
  draggable,
  dropTargetForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { open } from "@tauri-apps/plugin-dialog";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";

import { toDomainError } from "../lib/errors";
import { parseFrontmatter } from "../lib/frontmatter";
import { api, type PageSummary } from "../lib/ipc";
import { isImeComposing } from "../lib/keyboard";
import { markdownToDocJson } from "../editor/schema";
import { Button } from "../ui/Button";
import { Dialog, DialogActions } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Notice, type NoticeVariant } from "../ui/Notice";
import { EmptyState } from "../ui/Panel";
import { SidebarMenu, type SidebarMenuItem } from "./SidebarMenu";
import type { PagesStore } from "./store";
import { visibleRows } from "./tree";

type DropPosition = "before" | "after" | "inside";

const MIN_WIDTH = 208;
const MAX_WIDTH = 320;
const DEFAULT_WIDTH = 240;
const WIDTH_STEP = 8;

interface SidebarProps {
  store: PagesStore;
  open: boolean;
  onQuickSwitcher: () => void;
  onDeleteRequest: (page: PageSummary) => void;
  onOpenSettings: () => void;
}

interface NoticeState {
  message: string;
  variant: NoticeVariant;
}

export function Sidebar(props: SidebarProps) {
  const [renamingId, setRenamingId] = createSignal<string | null>(null);
  const [menuFor, setMenuFor] = createSignal<string | null>(null);
  const [notice, setNotice] = createSignal<NoticeState | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [width, setWidth] = createSignal(DEFAULT_WIDTH);
  const [resizing, setResizing] = createSignal(false);

  let noticeTimer: ReturnType<typeof setTimeout> | undefined;

  const rows = () => visibleRows(props.store.pages(), props.store.expanded());

  // The sidebar stays mounted so its width can animate. Drop transient inline
  // interactions when it closes, but keep the user's resized width for reopen.
  createEffect(() => {
    if (!props.open) {
      setMenuFor(null);
      setRenamingId(null);
    }
  });

  const announce = (message: string, variant: NoticeVariant = "neutral") => {
    setNotice({ message, variant });
    if (noticeTimer !== undefined) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      setNotice((current) => (current?.message === message ? null : current));
    }, 6000);
  };

  let resizeCleanup: (() => void) | undefined;

  onCleanup(() => {
    if (noticeTimer !== undefined) clearTimeout(noticeTimer);
    resizeCleanup?.();
  });

  const clampWidth = (value: number) =>
    Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(value)));

  const startResize = (event: PointerEvent) => {
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    const startX = event.clientX;
    const startWidth = width();
    setResizing(true);
    document.body.style.cursor = "col-resize";
    document.body.classList.add("select-none");
    handle.setPointerCapture?.(event.pointerId);

    const onMove = (moveEvent: PointerEvent) => {
      setWidth(clampWidth(startWidth + moveEvent.clientX - startX));
    };
    const cleanup = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      document.body.style.cursor = "";
      document.body.classList.remove("select-none");
      resizeCleanup = undefined;
      setResizing(false);
    };
    const stop = (upEvent: PointerEvent) => {
      handle.releasePointerCapture?.(upEvent.pointerId);
      cleanup();
    };

    resizeCleanup?.();
    resizeCleanup = cleanup;
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  };

  const onResizeKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setWidth((current) => clampWidth(current - WIDTH_STEP));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setWidth((current) => clampWidth(current + WIDTH_STEP));
    } else if (event.key === "Home") {
      event.preventDefault();
      setWidth(MIN_WIDTH);
    } else if (event.key === "End") {
      event.preventDefault();
      setWidth(MAX_WIDTH);
    }
  };

  const importMarkdown = async () => {
    const selection = await open({
      multiple: true,
      directory: false,
      filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdown"] }],
    });
    if (!selection) return;

    const paths = Array.isArray(selection) ? selection : [selection];
    setBusy(true);
    try {
      const files = await api.readImportFiles(paths);
      const parentId = props.store.selectedId();
      let imported = 0;
      const failures: string[] = [];

      for (const file of files) {
        if (file.contents === null) {
          failures.push(`${file.name}: ${file.error ?? "could not read"}`);
          continue;
        }

        const { id, title, body } = parseFrontmatter(file.contents);
        const docJson = markdownToDocJson(body);
        try {
          await api.pageImport({
            id: id ?? null,
            parentId,
            title: title ?? file.name,
            docJson,
            markdown: body,
          });
          imported += 1;
        } catch (caught) {
          failures.push(`${file.name}: ${toDomainError(caught).message}`);
        }
      }

      await props.store.refresh();
      if (parentId) props.store.expand(parentId);

      if (failures.length === 0) {
        announce(`Imported ${imported} page${imported === 1 ? "" : "s"}.`, "success");
      } else {
        announce(
          `Imported ${imported}. ${failures.length} failed: ${failures[0]}`,
          "danger",
        );
      }
    } catch (caught) {
      announce(`Import failed: ${toDomainError(caught).message}`, "danger");
    } finally {
      setBusy(false);
    }
  };

  const exportLibrary = async () => {
    const destination = await open({ directory: true, multiple: false });
    if (!destination || Array.isArray(destination)) return;

    setBusy(true);
    try {
      const summary = await api.libraryExport(destination);
      announce(`Exported ${summary.pages} pages to ${summary.destination}.`, "success");
    } catch (caught) {
      announce(`Export failed: ${toDomainError(caught).message}`, "danger");
    } finally {
      setBusy(false);
    }
  };

  const exportPage = async (page: PageSummary) => {
    const destination = await open({ directory: true, multiple: false });
    if (!destination || Array.isArray(destination)) return;

    setBusy(true);
    try {
      const summary = await api.libraryExport(destination, page.id);
      announce(`Exported ${summary.pages} pages to ${summary.destination}.`, "success");
    } catch (caught) {
      announce(`Export failed: ${toDomainError(caught).message}`, "danger");
    } finally {
      setBusy(false);
    }
  };

  const commitRename = async (page: PageSummary, value: string) => {
    setRenamingId(null);
    const next = value.trim();
    if (next === page.title) return;
    try {
      await props.store.renameInTree(page.id, next);
    } catch (caught) {
      announce(`Rename failed: ${toDomainError(caught).message}`, "danger");
    }
  };

  return (
    <aside
      id="pages-sidebar"
      class={`sidebar-shell relative flex shrink-0 justify-end ${
        props.open ? "" : "pointer-events-none"
      }`}
      data-open={props.open ? "true" : "false"}
      data-resizing={resizing() ? "true" : "false"}
      style={{ width: `${props.open ? width() : 0}px` }}
      aria-label="Pages"
      aria-hidden={props.open ? undefined : "true"}
      inert={!props.open}
    >
      <div
        class="sidebar-contents relative flex h-full shrink-0 flex-col border-r border-line bg-surface/60"
        style={{ width: `${width()}px` }}
      >
        <div
          class="group/resize absolute inset-y-0 right-0 z-20 flex w-2 cursor-col-resize touch-none items-stretch justify-end focus-visible:outline-none"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          aria-valuenow={width()}
          tabIndex={0}
          onPointerDown={startResize}
          onKeyDown={onResizeKeyDown}
          onDblClick={() => setWidth(DEFAULT_WIDTH)}
        >
          <span
            class={`w-[2px] transition-colors duration-150 ${
              resizing()
                ? "bg-accent/70"
                : "bg-transparent group-hover/resize:bg-accent/40 group-focus-visible/resize:bg-accent/55"
            }`}
            aria-hidden="true"
          />
        </div>

        <div class="relative flex min-h-0 flex-1 flex-col">
          <Show
            when={!props.store.showTrash()}
            fallback={
              <TrashList
                store={props.store}
                onNotice={announce}
                onClose={() => props.store.setShowTrash(false)}
              />
            }
          >
            <div
              class="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1.5 pb-2 pt-2"
              role="tree"
              aria-label="Page tree"
            >
              <Show
                when={rows().length > 0}
                fallback={
                  <EmptyState
                    class="px-3 py-6"
                    title="No pages yet"
                    description="Create a page to start writing."
                    actions={
                      <Button
                        variant="solid"
                        title="New page (⌘N)"
                        onClick={() => void props.store.createPage(null)}
                      >
                        <Icon name="plus" size={15} />
                        New page
                      </Button>
                    }
                  />
                }
              >
                <For each={rows()}>
                  {(row, index) => (
                    <TreeRow
                      store={props.store}
                      page={row.page}
                      depth={row.depth}
                      hasChildren={row.hasChildren}
                      expanded={row.expanded}
                      selected={props.store.selectedId() === row.page.id}
                      tabbable={
                        props.store.selectedId() === row.page.id ||
                        (index() === 0 && !props.store.selectedId())
                      }
                      renaming={renamingId() === row.page.id}
                      menuOpen={menuFor() === row.page.id}
                      onToggle={() => props.store.toggleExpand(row.page.id)}
                      onSelect={() => void props.store.select(row.page.id)}
                      onBeginRename={() => {
                        setMenuFor(null);
                        setRenamingId(row.page.id);
                      }}
                      onCommitRename={(value) => void commitRename(row.page, value)}
                      onCancelRename={() => setRenamingId(null)}
                      onMenu={() =>
                        setMenuFor(menuFor() === row.page.id ? null : row.page.id)
                      }
                      onCloseMenu={() => setMenuFor(null)}
                      onAddChild={() => {
                        setMenuFor(null);
                        void props.store.createPage(row.page.id);
                      }}
                      onDuplicate={() => {
                        setMenuFor(null);
                        void props.store.duplicatePage(row.page.id);
                      }}
                      onExport={() => {
                        setMenuFor(null);
                        void exportPage(row.page);
                      }}
                      onDelete={() => {
                        setMenuFor(null);
                        props.onDeleteRequest(row.page);
                      }}
                    />
                  )}
                </For>
              </Show>
            </div>
          </Show>

          <Show when={notice()}>
            {(current) => (
              <div class="pointer-events-none absolute inset-x-2 bottom-2 z-30">
                <Notice
                  variant={current().variant}
                  class="pointer-events-auto items-center rounded-lg border bg-surface shadow-lg"
                  action={
                    <Button
                      variant="ghost"
                      class="!size-6 !p-0"
                      title="Dismiss"
                      aria-label="Dismiss notice"
                      onClick={() => setNotice(null)}
                    >
                      <Icon name="close" size={14} />
                    </Button>
                  }
                >
                  {current().message}
                </Notice>
              </div>
            )}
          </Show>
        </div>

        <footer class="shrink-0 space-y-1.5 border-t border-line p-2">
          <Button
            variant="solid"
            size="md"
            class="w-full"
            title="New page (⌘N)"
            onClick={() => void props.store.createPage(null)}
          >
            <Icon name="plus" size={15} />
            New page
          </Button>
          <div class="grid grid-cols-4 gap-1">
            <Button
              variant="ghost"
              class="!h-auto min-w-0 flex-col gap-1 rounded-lg !px-1 py-1.5 text-[11px] leading-none"
              title="Import Markdown"
              aria-label="Import Markdown"
              disabled={busy()}
              onClick={() => void importMarkdown()}
            >
              <Icon name="import" size={14} />
              <span class="truncate">Import</span>
            </Button>
            <Button
              variant="ghost"
              class="!h-auto min-w-0 flex-col gap-1 rounded-lg !px-1 py-1.5 text-[11px] leading-none"
              title="Export the library as Markdown"
              aria-label="Export the library as Markdown"
              disabled={busy()}
              onClick={() => void exportLibrary()}
            >
              <Icon name="upload" size={14} />
              <span class="truncate">Export</span>
            </Button>
            <Button
              variant={props.store.showTrash() ? "secondary" : "ghost"}
              class={`!h-auto min-w-0 flex-col gap-1 rounded-lg !px-1 py-1.5 text-[11px] leading-none ${
                props.store.showTrash() ? "!border-accent/40 !bg-accent/12 !text-ink" : ""
              }`}
              title="Trash"
              aria-label="Trash"
              aria-pressed={props.store.showTrash()}
              onClick={() => props.store.setShowTrash(!props.store.showTrash())}
            >
              <span class="relative inline-flex">
                <Icon name="trash" size={14} />
                <Show when={props.store.trash().length > 0}>
                  <span
                    class="absolute -right-1 -top-0.5 size-1.5 rounded-full bg-warning"
                    aria-hidden="true"
                  />
                </Show>
              </span>
              <span class="truncate">Trash</span>
            </Button>
            <Button
              variant="ghost"
              class="!h-auto min-w-0 flex-col gap-1 rounded-lg !px-1 py-1.5 text-[11px] leading-none"
              title="Settings"
              aria-label="Settings"
              onClick={props.onOpenSettings}
            >
              <Icon name="settings" size={14} />
              <span class="truncate">Settings</span>
            </Button>
          </div>
        </footer>
      </div>
    </aside>
  );
}

interface TreeRowProps {
  store: PagesStore;
  page: PageSummary;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  selected: boolean;
  tabbable: boolean;
  renaming: boolean;
  menuOpen: boolean;
  onToggle: () => void;
  onSelect: () => void;
  onBeginRename: () => void;
  onCommitRename: (value: string) => void;
  onCancelRename: () => void;
  onMenu: () => void;
  onCloseMenu: () => void;
  onAddChild: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
}

function TreeRow(props: TreeRowProps) {
  let rowRef: HTMLDivElement | undefined;
  let menuButtonRef: HTMLButtonElement | undefined;
  let renameCancelled = false;
  const [dragging, setDragging] = createSignal(false);
  const [dropPosition, setDropPosition] = createSignal<DropPosition | null>(null);

  const computePosition = (clientY: number): DropPosition => {
    if (!rowRef) return "inside";
    const rect = rowRef.getBoundingClientRect();
    const ratio = rect.height === 0 ? 0.5 : (clientY - rect.top) / rect.height;
    if (ratio < 0.3) return "before";
    if (ratio > 0.7) return "after";
    return "inside";
  };

  createEffect(() => {
    const element = rowRef;
    if (!element) return;

    const pageId = props.page.id;
    const cleanups = [
      draggable({
        element,
        getInitialData: () => ({ pageId }),
        onDragStart: () => setDragging(true),
        onDrop: () => setDragging(false),
      }),
      dropTargetForElements({
        element,
        canDrop: ({ source }) => source.data["pageId"] !== pageId,
        getData: () => ({ pageId }),
        onDrag: ({ location }) =>
          setDropPosition(computePosition(location.current.input.clientY)),
        onDragLeave: () => setDropPosition(null),
        onDrop: ({ source, location }) => {
          const position = computePosition(location.current.input.clientY);
          setDropPosition(null);
          setDragging(false);
          const dragged = source.data["pageId"];
          if (typeof dragged === "string") {
            void props.store.movePage(dragged, position, pageId);
          }
        },
      }),
    ];

    onCleanup(() => {
      for (const cleanup of cleanups) cleanup();
    });
  });

  const menuItems = (): SidebarMenuItem[] => [
    { label: "New child page", icon: "plus", onSelect: props.onAddChild },
    { label: "Rename", icon: "file", onSelect: props.onBeginRename },
    { label: "Duplicate", icon: "copy", onSelect: props.onDuplicate },
    { label: "Export…", icon: "upload", onSelect: props.onExport },
    { label: "Delete…", icon: "trash", danger: true, onSelect: props.onDelete },
  ];

  return (
    <div
      ref={(element) => {
        rowRef = element;
      }}
      class="group relative flex h-[30px] items-center gap-0.5 rounded-md pr-1 text-[13px] leading-none outline-none transition-colors hover:bg-line/40 focus-visible:bg-line/50 before:pointer-events-none before:absolute before:inset-x-2 before:top-0 before:z-10 before:h-0.5 before:rounded-full after:pointer-events-none after:absolute after:inset-x-2 after:bottom-0 after:z-10 after:h-0.5 after:rounded-full"
      classList={{
        "bg-accent/12 font-medium text-ink hover:bg-accent/16": props.selected,
        "text-ink": !props.selected,
        "opacity-40": dragging(),
        "before:content-[''] before:bg-accent": dropPosition() === "before",
        "after:content-[''] after:bg-accent": dropPosition() === "after",
        "bg-accent/10 ring-1 ring-inset ring-accent": dropPosition() === "inside",
      }}
      style={{ "padding-left": `${props.depth * 14 + 4}px` }}
      role="treeitem"
      aria-level={props.depth + 1}
      aria-selected={props.selected}
      aria-current={props.selected ? "page" : undefined}
      aria-expanded={props.hasChildren ? props.expanded : undefined}
      tabIndex={props.tabbable ? 0 : -1}
      onClick={props.onSelect}
      onKeyDown={(event) => {
        if (isImeComposing(event)) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          props.onSelect();
        } else if (event.key === "F2") {
          event.preventDefault();
          props.onBeginRename();
        } else if (event.key === "ArrowRight" && props.hasChildren) {
          event.preventDefault();
          if (!props.expanded) props.onToggle();
        } else if (event.key === "ArrowLeft" && props.hasChildren) {
          event.preventDefault();
          if (props.expanded) props.onToggle();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const items = Array.from(
            event.currentTarget.parentElement?.querySelectorAll<HTMLElement>(
              '[role="treeitem"]',
            ) ?? [],
          );
          const index = items.indexOf(event.currentTarget);
          const next = items[index + (event.key === "ArrowDown" ? 1 : -1)];
          if (next) {
            next.focus();
            next.click();
          }
        }
      }}
      onDblClick={props.onBeginRename}
    >
      <button
        type="button"
        class="flex size-5 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-line/55 hover:text-ink"
        classList={{ "opacity-0 pointer-events-none": !props.hasChildren }}
        onClick={(event) => {
          if (!props.hasChildren) return;
          event.stopPropagation();
          props.onToggle();
        }}
        aria-label={props.expanded ? "Collapse" : "Expand"}
        aria-hidden={!props.hasChildren}
        tabIndex={-1}
      >
        <Icon
          name="chevron-right"
          size={14}
          class={`transition-transform duration-150 ${props.expanded ? "rotate-90" : ""}`}
        />
      </button>

      <Show
        when={props.renaming}
        fallback={
          <span class="min-w-0 flex-1 truncate px-0.5" title={props.page.title}>
            {props.page.title}
          </span>
        }
      >
        <input
          ref={(element) => {
            renameCancelled = false;
            queueMicrotask(() => {
              if (!element.isConnected) return;
              element.focus();
              element.select();
            });
          }}
          class="h-6 min-w-0 flex-1 rounded-md border border-accent bg-surface px-1.5 text-[13px] font-normal leading-none text-ink outline-none"
          value={props.page.title}
          aria-label="Rename page"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (isImeComposing(event)) return;
            if (event.key === "Enter") {
              event.preventDefault();
              props.onCommitRename(event.currentTarget.value);
            } else if (event.key === "Escape") {
              event.preventDefault();
              renameCancelled = true;
              props.onCancelRename();
            }
          }}
          onBlur={(event) => {
            if (renameCancelled) return;
            props.onCommitRename(event.currentTarget.value);
          }}
        />
      </Show>

      <div class="flex size-6 shrink-0 items-center justify-center">
        <button
          ref={(element) => {
            menuButtonRef = element;
          }}
          type="button"
          class="flex size-6 items-center justify-center rounded text-ink-muted opacity-0 transition-[opacity,background-color,color] duration-150 hover:bg-line/60 hover:text-ink group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
          classList={{ "opacity-100 bg-line/60 text-ink": props.menuOpen }}
          onClick={(event) => {
            event.stopPropagation();
            props.onMenu();
          }}
          aria-label="Page actions"
          aria-haspopup="menu"
          aria-expanded={props.menuOpen}
        >
          <Icon name="more" size={15} />
        </button>
      </div>

      <Show when={props.menuOpen}>
        {menuButtonRef ? (
          <SidebarMenu
            anchor={menuButtonRef}
            items={menuItems()}
            onClose={props.onCloseMenu}
          />
        ) : null}
      </Show>
    </div>
  );
}

function TrashList(props: {
  store: PagesStore;
  onClose: () => void;
  onNotice: (message: string, variant?: NoticeVariant) => void;
}) {
  const [pendingPurge, setPendingPurge] = createSignal<PageSummary | null>(null);

  const restore = async (id: string) => {
    try {
      await props.store.restorePage(id);
      props.onNotice("Page restored.", "success");
    } catch (caught) {
      props.onNotice(`Restore failed: ${toDomainError(caught).message}`, "danger");
    }
  };

  const purge = async (id: string) => {
    try {
      await props.store.purgePage(id);
      props.onNotice("Page deleted forever.", "neutral");
    } catch (caught) {
      props.onNotice(`Delete failed: ${toDomainError(caught).message}`, "danger");
    }
  };

  const confirmPurge = async (page: PageSummary) => {
    setPendingPurge(null);
    await purge(page.id);
  };

  return (
    <div class="panel-enter flex min-h-0 flex-1 flex-col">
      <div class="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line px-2">
        <div class="flex min-w-0 items-center gap-1.5 px-1">
          <Icon name="trash" size={14} class="text-ink-muted" />
          <h2 class="truncate text-xs font-semibold tracking-tight text-ink">Trash</h2>
          <Show when={props.store.trash().length > 0}>
            <span class="rounded-full bg-line/60 px-1.5 py-0.5 text-[10px] font-medium leading-none text-ink-muted">
              {props.store.trash().length}
            </span>
          </Show>
        </div>
        <Button variant="ghost" title="Back to pages" onClick={props.onClose}>
          <Icon name="chevron-left" size={14} />
          Back
        </Button>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
        <Show
          when={props.store.trash().length > 0}
          fallback={
            <EmptyState
              class="px-3 py-6"
              title="Trash is empty"
              description="Deleted pages appear here until you purge them."
            />
          }
        >
          <ul class="space-y-0.5" aria-label="Deleted pages">
            <For each={props.store.trash()}>
              {(page) => (
                <li class="flex min-h-8 items-center gap-1 rounded-md px-2 py-1 text-[13px] transition-colors hover:bg-line/40">
                  <span class="min-w-0 flex-1 truncate text-ink" title={page.title}>
                    {page.title}
                  </span>
                  <Button
                    variant="ghost"
                    class="!size-6 !p-0 text-ink-muted hover:!bg-accent/12 hover:!text-accent"
                    title={`Restore ${page.title}`}
                    aria-label={`Restore ${page.title}`}
                    onClick={() => void restore(page.id)}
                  >
                    <Icon name="restore" size={14} />
                  </Button>
                  <Button
                    variant="ghost"
                    class="!size-6 !p-0 !text-danger hover:!bg-danger/10"
                    title={`Delete ${page.title} permanently`}
                    aria-label={`Delete ${page.title} permanently`}
                    onClick={() => setPendingPurge(page)}
                  >
                    <Icon name="trash" size={14} />
                  </Button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>

      <Show when={pendingPurge()}>
        {(page) => (
          <Dialog
            title="Delete page permanently?"
            description={`“${page().title}” will be deleted forever. This cannot be undone.`}
            onClose={() => setPendingPurge(null)}
          >
            <DialogActions>
              <Button onClick={() => setPendingPurge(null)}>Cancel</Button>
              <Button variant="danger" onClick={() => void confirmPurge(page())}>
                Delete forever
              </Button>
            </DialogActions>
          </Dialog>
        )}
      </Show>
    </div>
  );
}
