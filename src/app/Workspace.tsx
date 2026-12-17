import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  onCleanup,
  onMount,
  Show,
} from "solid-js";

import { preconditionReasons } from "../ai/preconditions";
import { activeAiRun } from "../ai/run";
import { buildAiUnits, unitsWordCount } from "../ai/segments";
import type { DeleteStrategy, LibraryHealth, PageSummary } from "../lib/ipc";
import { ai, api } from "../lib/ipc";
import { isImeComposing } from "../lib/keyboard";
import { toDomainError } from "../lib/errors";
import { Button } from "../ui/Button";
import { Dialog, DialogActions } from "../ui/Dialog";
import { EmptyState } from "../ui/Panel";
import { Icon } from "../ui/Icon";
import { PageView, type ActivePanel } from "../pages/PageView";
import { QuickSwitcher } from "../pages/QuickSwitcher";
import { Sidebar } from "../pages/Sidebar";
import { createPagesStore } from "../pages/store";
import { moveTargets, pagePath } from "../pages/tree";
import { Settings } from "../settings/Settings";
import { DeleteStrategyOptions } from "./DeleteStrategyOptions";
import { WorkspaceTitlebar } from "./WorkspaceTitlebar";

export function Workspace(props: { health: LibraryHealth }) {
  const store = createPagesStore();
  const [switcherOpen, setSwitcherOpen] = createSignal(false);
  const [sidebarOpen, setSidebarOpen] = createSignal(true);
  const [activePanel, setActivePanel] = createSignal<ActivePanel | null>(null);
  const [focusMode, setFocusMode] = createSignal(false);
  const [pendingDelete, setPendingDelete] = createSignal<PageSummary | null>(null);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [keyRevision, setKeyRevision] = createSignal(0);
  const [appInfo] = createResource(() => api.appInfo());
  const [keyStatus] = createResource(
    () => keyRevision(),
    () => ai.keyStatus(),
  );
  const refreshKeyStatus = () => setKeyRevision((revision) => revision + 1);
  const [strategy, setStrategy] = createSignal<DeleteStrategy>("move_children_up");

  const reasons = createMemo(() => {
    if (!store.page()) return { review: null, refactor: null };
    const units = buildAiUnits(store.docJson());
    return preconditionReasons({
      keyConfigured: keyStatus.error
        ? false
        : keyStatus()
          ? keyStatus()!.configured
          : null,
      unitCount: units.length,
      wordCount: unitsWordCount(units),
      activeAiRun: activeAiRun(),
    });
  });

  const togglePanel = (panel: ActivePanel) => {
    if (!store.page()) return;
    if (panel === "review" && reasons().review !== null) return;
    if (panel === "refactor" && reasons().refactor !== null) return;
    setActivePanel((current) => (current === panel ? null : panel));
  };

  createEffect(() => {
    if (!store.page()) {
      setActivePanel(null);
      setFocusMode(false);
    }
  });

  onMount(() => {
    void (async () => {
      // Make today's backup after the workspace is interactive, not during
      // launch: the window is already usable by the time this runs.
      void api.backupEnsure().catch(() => {
        // Backups are protective, never blocking.
      });

      await store.loadExpanded();
      await store.refresh();
      await store.refreshTrash();

      // Reopen where the user left off: the most recently edited page.
      if (!store.selectedId() && store.pages().length > 0) {
        const mostRecent = [...store.pages()].sort((a, b) =>
          a.updatedAt < b.updatedAt ? 1 : -1,
        )[0];
        if (mostRecent) await store.select(mostRecent.id);
      }
    })();
  });

  const hasChildren = () => {
    const target = pendingDelete();
    if (!target) return false;
    return store.pages().some((page) => page.parentId === target.id);
  };

  const closeSwitcher = () => setSwitcherOpen(false);

  // If the shortcut closes the sidebar while focus is inside it, hand focus
  // back to the titlebar toggle instead of stranding it in an inert subtree.
  createEffect(() => {
    if (sidebarOpen()) return;
    const sidebar = document.getElementById("pages-sidebar");
    if (sidebar?.contains(document.activeElement)) {
      document.getElementById("pages-sidebar-toggle")?.focus();
    }
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (isImeComposing(event)) return;
    const modifier = event.metaKey || event.ctrlKey;

    if (!modifier) return;

    if (event.key === "n") {
      event.preventDefault();
      const parent = event.shiftKey ? store.selectedId() : null;
      void store.createPage(parent);
      return;
    }

    if (event.key.toLowerCase() === "r" && event.shiftKey) {
      event.preventDefault();
      togglePanel("review");
      return;
    }

    if (event.key.toLowerCase() === "f" && event.shiftKey) {
      event.preventDefault();
      togglePanel("refactor");
      return;
    }

    if (event.key === "k") {
      event.preventDefault();
      setSwitcherOpen(true);
      return;
    }

    if (event.key === "s") {
      event.preventDefault();
      void store.flush();
      return;
    }

    if (event.key === "\\") {
      event.preventDefault();
      setSidebarOpen((open) => !open);
      return;
    }

    const selected = store.selectedId();
    if (event.altKey && selected) {
      const targets = moveTargets(store.pages(), selected);
      const mapping = {
        ArrowUp: targets.up,
        ArrowDown: targets.down,
        ArrowRight: targets.right,
        ArrowLeft: targets.left,
      } as const;
      const target = mapping[event.key as keyof typeof mapping];
      if (target) {
        event.preventDefault();
        void store.movePage(selected, target.relation, target.targetId);
      }
    }
  };

  onMount(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Never lose the last keystrokes: flush before the window goes away.
  onMount(() => {
    let unlisten: (() => void) | undefined;
    void getCurrentWindow()
      .onCloseRequested(async () => {
        await store.flush();
      })
      .then((stop) => {
        unlisten = stop;
      })
      .catch(() => {
        // Older runtime or missing capability: autosave debounce still applies.
      });
    onCleanup(() => unlisten?.());
  });

  const confirmDelete = async () => {
    const target = pendingDelete();
    if (!target) return;
    setPendingDelete(null);
    try {
      await store.deletePage(target.id, hasChildren() ? strategy() : "move_children_up");
    } catch (caught) {
      store.setError(toDomainError(caught));
    }
  };

  const breadcrumbs = createMemo(() => {
    const current = store.page();
    if (!current) return [];
    return pagePath(store.pages(), current.id, store.title());
  });

  return (
    <div class="flex h-full flex-col">
      <WorkspaceTitlebar
        sidebarOpen={sidebarOpen()}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
        onSearch={() => setSwitcherOpen(true)}
        breadcrumbs={breadcrumbs()}
        onSelectPage={(id) => void store.select(id)}
        pageControls={
          store.page()
            ? {
                activePanel: activePanel(),
                focusMode: focusMode(),
                reviewReason: reasons().review,
                refactorReason: reasons().refactor,
                onTogglePanel: togglePanel,
                onToggleFocus: () => setFocusMode((value) => !value),
              }
            : undefined
        }
      />

      <div class="flex min-h-0 flex-1">
        <Sidebar
          store={store}
          open={sidebarOpen()}
          onQuickSwitcher={() => setSwitcherOpen(true)}
          onDeleteRequest={(page) => {
            setStrategy("move_children_up");
            setPendingDelete(page);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <main class="flex min-w-0 flex-1 flex-col">
          <Show
            when={store.page()}
            fallback={
              <EmptyState
                class="flex-1 justify-center"
                title="Nothing open"
                description="Pick a page in the sidebar, or start a new one. Everything stays on this Mac."
                actions={
                  <>
                    <Button variant="solid" onClick={() => void store.createPage(null)}>
                      <Icon name="plus" size={14} />
                      New page
                    </Button>
                    <Button onClick={() => setSwitcherOpen(true)}>
                      <Icon name="search" size={14} />
                      Search (⌘K)
                    </Button>
                  </>
                }
              />
            }
          >
            <PageView
              store={store}
              readOnly={props.health.readOnly}
              keyRevision={keyRevision()}
              activePanel={activePanel()}
              focusMode={focusMode()}
              onClosePanel={() => setActivePanel(null)}
            />
          </Show>
        </main>
      </div>

      <Show when={switcherOpen()}>
        <QuickSwitcher store={store} onClose={closeSwitcher} />
      </Show>

      <Show when={settingsOpen()}>
        <Settings
          health={props.health}
          version={appInfo()?.version ?? ""}
          onKeyChange={refreshKeyStatus}
          onClose={() => {
            setSettingsOpen(false);
            refreshKeyStatus();
          }}
        />
      </Show>

      <Show when={pendingDelete()}>
        {(page) => (
          <Dialog
            title="Delete this page?"
            description={`“${page().title}” moves to the trash and can be restored.`}
            onClose={() => setPendingDelete(null)}
          >
            <Show when={hasChildren()}>
              <DeleteStrategyOptions strategy={strategy()} onChange={setStrategy} />
            </Show>

            <DialogActions>
              <Button onClick={() => setPendingDelete(null)}>Cancel</Button>
              <Button variant="danger" onClick={() => void confirmDelete()}>
                Delete
              </Button>
            </DialogActions>
          </Dialog>
        )}
      </Show>
    </div>
  );
}
