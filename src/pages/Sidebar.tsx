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
import type { PagesStore } from "./store";
import { visibleRows } from "./tree";

type DropPosition = "before" | "after" | "inside";

interface SidebarProps {
  store: PagesStore;
  onQuickSwitcher: () => void;
  onDeleteRequest: (page: PageSummary) => void;
  onOpenSettings: () => void;
}

export function Sidebar(props: SidebarProps) {
  const [renamingId, setRenamingId] = createSignal<string | null>(null);
  const [menuFor, setMenuFor] = createSignal<string | null>(null);
  const [notice, setNotice] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);

  const rows = () => visibleRows(props.store.pages(), props.store.expanded());

  const announce = (message: string) => {
    setNotice(message);
    setTimeout(
      () => setNotice((current) => (current === message ? null : current)),
      6000,
    );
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
        announce(`Imported ${imported} page${imported === 1 ? "" : "s"}.`);
      } else {
        announce(`Imported ${imported}. ${failures.length} failed: ${failures[0]}`);
      }
    } catch (caught) {
      announce(`Import failed: ${toDomainError(caught).message}`);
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
      announce(`Exported ${summary.pages} pages to ${summary.destination}.`);
    } catch (caught) {
      announce(`Export failed: ${toDomainError(caught).message}`);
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
      announce(`Exported ${summary.pages} pages to ${summary.destination}.`);
    } catch (caught) {
      announce(`Export failed: ${toDomainError(caught).message}`);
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
      announce(`Rename failed: ${toDomainError(caught).message}`);
    }
  };

  return (
    <aside
      class="flex w-60 shrink-0 flex-col border-r border-line bg-surface/60"
      aria-label="Pages"
    >
      <div class="titlebar-drag flex h-10 items-center justify-between px-3">
        <span class="text-[13px] font-semibold tracking-tight">Sloth Note</span>
        <button
          class="rounded px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-line/60 hover:text-ink"
          onClick={props.onQuickSwitcher}
          title="Quick switcher (⌘K)"
          aria-label="Quick switcher (⌘K)"
        >
          ⌘K
        </button>
      </div>

      <div class="flex min-h-0 flex-1 flex-col">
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
            class="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
            role="tree"
            aria-label="Page tree"
          >
            <Show
              when={rows().length > 0}
              fallback={
                <div class="px-2 py-6 text-center">
                  <p class="text-xs text-ink-muted">No pages yet.</p>
                  <Button
                    class="mt-2"
                    variant="solid"
                    onClick={() => void props.store.createPage(null)}
                  >
                    New page
                  </Button>
                </div>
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
          {(message) => (
            <p
              class="mx-2 mb-1 rounded border border-line bg-canvas px-2 py-1 text-[11px] leading-snug text-ink-muted"
              role="status"
              aria-live="polite"
            >
              {message()}
            </p>
          )}
        </Show>

        <div class="flex flex-wrap items-center gap-1 border-t border-line px-2 py-2">
          <Button
            variant="ghost"
            title="New page (⌘N)"
            onClick={() => void props.store.createPage(null)}
          >
            + Page
          </Button>
          <Button
            variant="ghost"
            title="Import Markdown"
            disabled={busy()}
            onClick={() => void importMarkdown()}
          >
            Import
          </Button>
          <Button
            variant="ghost"
            title="Export the library as Markdown"
            disabled={busy()}
            onClick={() => void exportLibrary()}
          >
            Export
          </Button>
          <Button
            variant="ghost"
            title="Trash"
            onClick={() => props.store.setShowTrash(!props.store.showTrash())}
          >
            Trash
          </Button>
          <Button
            variant="ghost"
            class="ml-auto"
            title="Settings"
            aria-label="Settings"
            onClick={props.onOpenSettings}
          >
            ⚙
          </Button>
        </div>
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

  return (
    <div
      ref={(element) => {
        rowRef = element;
      }}
      class="group relative flex items-center gap-1 rounded px-1 py-0.5 text-[13px]"
      classList={{
        "bg-accent/12 text-ink": props.selected,
        "text-ink": !props.selected,
        "opacity-40": dragging(),
        "border-t-2 border-accent": dropPosition() === "before",
        "border-b-2 border-accent": dropPosition() === "after",
        "ring-1 ring-accent": dropPosition() === "inside",
      }}
      style={{ "padding-left": `${props.depth * 14}px` }}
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
        class="flex size-4 shrink-0 items-center justify-center text-[10px] text-ink-muted hover:text-ink"
        onClick={(event) => {
          event.stopPropagation();
          props.onToggle();
        }}
        aria-label={props.expanded ? "Collapse" : "Expand"}
        aria-hidden={!props.hasChildren}
        tabIndex={-1}
      >
        <Show when={props.hasChildren} fallback={<span class="opacity-0">›</span>}>
          <span classList={{ "rotate-90": props.expanded }}>›</span>
        </Show>
      </button>

      <Show
        when={props.renaming}
        fallback={
          <span class="min-w-0 flex-1 truncate" title={props.page.title}>
            {props.page.title}
          </span>
        }
      >
        <input
          class="min-w-0 flex-1 rounded border border-accent bg-canvas px-1 text-[13px] outline-none"
          value={props.page.title}
          aria-label="Rename page"
          autofocus
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (isImeComposing(event)) return;
            if (event.key === "Enter") {
              event.preventDefault();
              props.onCommitRename(event.currentTarget.value);
            } else if (event.key === "Escape") {
              event.preventDefault();
              props.onCancelRename();
            }
          }}
          onBlur={(event) => props.onCommitRename(event.currentTarget.value)}
        />
      </Show>

      <button
        class="hidden shrink-0 rounded px-1 text-[11px] text-ink-muted hover:bg-line/60 hover:text-ink group-hover:block group-focus-within:block"
        classList={{ block: props.menuOpen }}
        onClick={(event) => {
          event.stopPropagation();
          props.onMenu();
        }}
        aria-label="Page actions"
        aria-haspopup="menu"
        aria-expanded={props.menuOpen}
      >
        ⋯
      </button>

      <Show when={props.menuOpen}>
        <div
          class="absolute right-1 top-full z-30 mt-0.5 w-36 rounded-md border border-line bg-surface py-1 shadow-lg"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              props.onCloseMenu();
            }
          }}
          role="menu"
          aria-label="Page actions"
        >
          <MenuItem label="New child page" onClick={props.onAddChild} />
          <MenuItem label="Rename" onClick={props.onBeginRename} />
          <MenuItem label="Duplicate" onClick={props.onDuplicate} />
          <MenuItem label="Export…" onClick={props.onExport} />
          <MenuItem label="Delete…" danger onClick={props.onDelete} />
        </div>
      </Show>
    </div>
  );
}

function MenuItem(props: { label: string; danger?: boolean; onClick: () => void }) {
  return (
    <button
      class="block w-full px-3 py-1 text-left text-xs hover:bg-line/60"
      classList={{ "text-danger": props.danger, "text-ink": !props.danger }}
      role="menuitem"
      onClick={props.onClick}
    >
      {props.label}
    </button>
  );
}

function TrashList(props: {
  store: PagesStore;
  onClose: () => void;
  onNotice: (message: string) => void;
}) {
  const restore = async (id: string) => {
    try {
      await props.store.restorePage(id);
      props.onNotice("Page restored.");
    } catch (caught) {
      props.onNotice(`Restore failed: ${toDomainError(caught).message}`);
    }
  };

  const purge = async (id: string) => {
    try {
      await props.store.purgePage(id);
      props.onNotice("Page deleted forever.");
    } catch (caught) {
      props.onNotice(`Delete failed: ${toDomainError(caught).message}`);
    }
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="flex items-center justify-between px-3 pb-1">
        <span class="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
          Trash
        </span>
        <Button variant="ghost" onClick={props.onClose}>
          Back
        </Button>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <Show
          when={props.store.trash().length > 0}
          fallback={
            <p class="px-2 py-6 text-center text-xs text-ink-muted">Trash is empty.</p>
          }
        >
          <For each={props.store.trash()}>
            {(page) => (
              <div class="flex items-center gap-1 rounded px-1 py-1 text-[13px] hover:bg-line/40">
                <span class="min-w-0 flex-1 truncate" title={page.title}>
                  {page.title}
                </span>
                <button
                  class="rounded px-1 text-[11px] text-ink-muted hover:text-ink"
                  onClick={() => void restore(page.id)}
                  aria-label={`Restore ${page.title}`}
                >
                  Restore
                </button>
                <button
                  class="rounded px-1 text-[11px] text-danger hover:opacity-80"
                  onClick={() => void purge(page.id)}
                  aria-label={`Delete ${page.title} permanently`}
                >
                  Delete
                </button>
              </div>
            )}
          </For>
        </Show>
      </div>
    </div>
  );
}
