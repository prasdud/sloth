import { getCurrentWindow } from "@tauri-apps/api/window";
import { createResource, createSignal, onCleanup, onMount, Show } from "solid-js";

import type { DeleteStrategy, LibraryHealth, PageSummary } from "../lib/ipc";
import { isImeComposing } from "../lib/keyboard";
import { toDomainError } from "../lib/errors";
import { Button } from "../ui/Button";
import { Dialog, DialogActions } from "../ui/Dialog";
import { api } from "../lib/ipc";
import { PageView } from "../pages/PageView";
import { QuickSwitcher } from "../pages/QuickSwitcher";
import { Sidebar } from "../pages/Sidebar";
import { createPagesStore } from "../pages/store";
import { moveTargets } from "../pages/tree";
import { Settings } from "../settings/Settings";

export function Workspace(props: { health: LibraryHealth }) {
  const store = createPagesStore();
  const [switcherOpen, setSwitcherOpen] = createSignal(false);
  const [sidebarOpen, setSidebarOpen] = createSignal(true);
  const [pendingDelete, setPendingDelete] = createSignal<PageSummary | null>(null);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [keyRevision, setKeyRevision] = createSignal(0);
  const [appInfo] = createResource(() => api.appInfo());
  const refreshKeyStatus = () => setKeyRevision((revision) => revision + 1);
  const [strategy, setStrategy] = createSignal<DeleteStrategy>("move_children_up");

  onMount(() => {
    void (async () => {
      // Theme is a per-user preference; apply it before the first paint of
      // content so light/dark does not flash.
      try {
        const theme = await api.settingsGet("ui.theme");
        if (theme) document.documentElement.dataset["theme"] = theme;
      } catch {
        // Cosmetic only.
      }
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
      window.dispatchEvent(new CustomEvent("sloth:review"));
      return;
    }

    if (event.key.toLowerCase() === "f" && event.shiftKey) {
      event.preventDefault();
      window.dispatchEvent(new CustomEvent("sloth:refactor"));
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

  return (
    <div class="flex h-full flex-col">
      <div class="titlebar-drag h-7 shrink-0" aria-hidden="true" />

      <div class="flex min-h-0 flex-1">
        <Show
          when={sidebarOpen()}
          fallback={
            <div class="flex w-10 shrink-0 flex-col items-center border-r border-line py-2">
              <button
                class="rounded p-1 text-xs text-ink-muted hover:bg-line/60 hover:text-ink"
                onClick={() => setSidebarOpen(true)}
                title="Show sidebar (⌘\\)"
                aria-label="Show sidebar"
              >
                »
              </button>
            </div>
          }
        >
          <Sidebar
            store={store}
            onQuickSwitcher={() => setSwitcherOpen(true)}
            onDeleteRequest={(page) => {
              setStrategy("move_children_up");
              setPendingDelete(page);
            }}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </Show>

        <main class="flex min-w-0 flex-1 flex-col">
          <div class="titlebar-drag h-10 shrink-0" />

          <Show
            when={store.page()}
            fallback={
              <div class="flex flex-1 flex-col items-center justify-center px-10 text-center">
                <h1 class="text-lg font-semibold tracking-tight">Nothing open</h1>
                <p class="mt-1 max-w-sm text-xs leading-relaxed text-ink-muted">
                  Pick a page in the sidebar, or start a new one. Everything stays on this
                  Mac.
                </p>
                <div class="mt-4 flex gap-2">
                  <Button variant="solid" onClick={() => void store.createPage(null)}>
                    New page
                  </Button>
                  <Button onClick={() => setSwitcherOpen(true)}>Search (⌘K)</Button>
                </div>
              </div>
            }
          >
            <PageView
              store={store}
              readOnly={props.health.readOnly}
              keyRevision={keyRevision()}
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
              <div
                class="space-y-2"
                role="radiogroup"
                aria-label="What happens to child pages?"
              >
                <StrategyOption
                  label="Move child pages up"
                  description="Children stay in the tree, one level higher."
                  selected={strategy() === "move_children_up"}
                  onSelect={() => setStrategy("move_children_up")}
                />
                <StrategyOption
                  label="Delete the page and its children"
                  description="The whole subtree moves to the trash together."
                  selected={strategy() === "delete_subtree"}
                  onSelect={() => setStrategy("delete_subtree")}
                />
              </div>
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

function StrategyOption(props: {
  label: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      class="block w-full rounded-md border px-3 py-2 text-left"
      classList={{
        "border-accent bg-accent/8": props.selected,
        "border-line hover:bg-line/40": !props.selected,
      }}
      onClick={props.onSelect}
      role="radio"
      aria-checked={props.selected}
    >
      <span class="block text-xs font-medium">{props.label}</span>
      <span class="mt-0.5 block text-[11px] text-ink-muted">{props.description}</span>
    </button>
  );
}
