import { createSignal } from "solid-js";

import { toDomainError, type DomainError } from "../lib/errors";
import {
  api,
  type Api,
  type DeleteStrategy,
  type MoveRelation,
  type Page,
  type PageSummary,
} from "../lib/ipc";
import { ancestorsOf } from "./tree";

export type SaveState = "saved" | "dirty" | "saving" | "error";

const SAVE_DEBOUNCE_MS = 500;
const EXPANDED_KEY = "ui.expanded";

/**
 * All page-tree and editor state for the workspace. Solid signals only: no
 * global store library, and no component reads the IPC layer directly.
 */
export function createPagesStore(client: Api = api) {
  const [pages, setPages] = createSignal<PageSummary[]>([]);
  const [trash, setTrash] = createSignal<PageSummary[]>([]);
  const [expanded, setExpanded] = createSignal<Set<string>>(new Set());
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [page, setPage] = createSignal<Page | null>(null);
  const [title, setTitle] = createSignal("");
  const [text, setText] = createSignal("");
  const [docJson, setDocJson] = createSignal("");
  const [saveState, setSaveState] = createSignal<SaveState>("saved");
  const [error, setError] = createSignal<DomainError | null>(null);
  const [showTrash, setShowTrash] = createSignal(false);
  const [reloadToken, setReloadToken] = createSignal(0);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let titleDirty = false;
  let textDirty = false;
  let expansionTimer: ReturnType<typeof setTimeout> | undefined;

  const cancelSave = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const schedule = () => {
    cancelSave();
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, SAVE_DEBOUNCE_MS);
  };

  const refresh = async () => {
    setPages(await client.pagesList());
  };

  const refreshTrash = async () => {
    setTrash(await client.pagesTrash());
  };

  const persistExpanded = (next: Set<string>) => {
    if (expansionTimer !== undefined) clearTimeout(expansionTimer);
    expansionTimer = setTimeout(() => {
      void client.settingsSet(EXPANDED_KEY, JSON.stringify([...next]));
    }, 300);
  };

  const loadExpanded = async () => {
    try {
      const stored = await client.settingsGet(EXPANDED_KEY);
      if (stored) {
        setExpanded(new Set(JSON.parse(stored) as string[]));
      }
    } catch {
      // UI state only: a bad value must never block startup.
    }
  };

  const expand = (id: string) => {
    setExpanded((current) => {
      if (current.has(id)) return current;
      const next = new Set(current);
      next.add(id);
      persistExpanded(next);
      return next;
    });
  };

  const toggleExpand = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      persistExpanded(next);
      return next;
    });
  };

  const loadPage = async (id: string) => {
    const loaded = await client.pageGet(id);
    // Draft signals first: the editor mount reads docJson synchronously, so
    // setting `page` before the draft would construct an empty document.
    setTitle(loaded.title);
    setText(loaded.markdownCache);
    setDocJson(loaded.docJson);
    setSaveState("saved");
    // Reset dirty flags before mounting the editor: its first update (block-id
    // assignment) must be allowed to schedule its own save, not be cancelled
    // by this load finishing.
    titleDirty = false;
    textDirty = false;
    setPage(loaded);
  };

  /** Writes any pending edits. Returns false when the save failed. */
  const flush = async (): Promise<boolean> => {
    cancelSave();
    const current = page();
    if (!current) return true;

    if (titleDirty) {
      const value = title();
      titleDirty = false;
      try {
        const renamed = await client.pageRename(current.id, value);
        setPage(renamed);
        setTitle(renamed.title);
        await refresh();
      } catch (caught) {
        titleDirty = true;
        setError(toDomainError(caught));
        setSaveState("error");
        return false;
      }
    }

    if (textDirty) {
      const markdown = text();
      const document = docJson();
      textDirty = false;
      setSaveState("saving");
      try {
        const result = await client.pageSave(current.id, current.rev, document, markdown);
        setSaveState("saved");
        setError(null);
        setPage({
          ...(page() ?? current),
          rev: result.rev,
          updatedAt: result.updatedAt,
          docJson: document,
          markdownCache: markdown,
        });
        await refresh();
      } catch (caught) {
        textDirty = true;
        const domain = toDomainError(caught);
        setError(domain);
        setSaveState("error");
        if (domain.code === "conflict") {
          // Reload the authoritative revision so Retry can succeed, but keep
          // the user's unsaved text on screen.
          try {
            const fresh = await client.pageGet(current.id);
            setPage(fresh);
          } catch {
            // Leave the banner up; the next Retry reports the real problem.
          }
        }
        return false;
      }
    }

    return true;
  };

  const select = async (id: string | null) => {
    if (id === selectedId()) return;
    await flush();
    if (id === null) {
      setSelectedId(null);
      setPage(null);
      setTitle("");
      setText("");
      setDocJson("");
      setSaveState("saved");
      return;
    }

    for (const ancestor of ancestorsOf(pages(), id)) expand(ancestor);

    try {
      setSelectedId(id);
      await loadPage(id);
      setError(null);
      setShowTrash(false);
    } catch (caught) {
      setError(toDomainError(caught));
    }
  };

  const createPage = async (parentId: string | null = null) => {
    await flush();
    const created = await client.pageCreate(parentId, "Untitled");
    await refresh();
    if (parentId) expand(parentId);
    setSelectedId(created.id);
    await loadPage(created.id);
    return created;
  };

  const renameInTree = async (id: string, nextTitle: string) => {
    await client.pageRename(id, nextTitle);
    await refresh();
    if (page()?.id === id) {
      setTitle(nextTitle.trim() === "" ? "Untitled" : nextTitle.trim());
    }
  };

  const duplicatePage = async (id: string) => {
    await flush();
    const copy = await client.pageDuplicate(id);
    await refresh();
    if (copy.parentId) expand(copy.parentId);
    await select(copy.id);
  };

  const deletePage = async (id: string, strategy: DeleteStrategy) => {
    await flush();
    await client.pageDelete(id, strategy);
    await refresh();
    await refreshTrash();
    if (selectedId() === id) {
      setSelectedId(null);
      setPage(null);
      setShowTrash(false);
    }
  };

  const restorePage = async (id: string) => {
    await client.pageRestore(id);
    await refresh();
    await refreshTrash();
  };

  const purgePage = async (id: string) => {
    await client.pagePurge(id);
    await refreshTrash();
    await refresh();
  };

  const movePage = async (id: string, relation: MoveRelation, targetId: string) => {
    await flush();
    const moved = await client.pageMove(id, relation, targetId);
    await refresh();
    if (relation === "inside") expand(targetId);
    if (moved.parentId) expand(moved.parentId);
  };

  /// Re-reads the open page from the database (after a version restore).
  const reload = async () => {
    const id = selectedId();
    if (!id) return;
    await loadPage(id);
    setReloadToken((token) => token + 1);
  };

  const search = (query: string, limit = 20) => client.pagesSearch(query, limit);

  const onTitleInput = (value: string) => {
    setTitle(value);
    titleDirty = true;
    setSaveState("dirty");
    schedule();
  };

  /** Called by the editor with both representations in one change. */
  const onDocChange = (document: string, markdown: string) => {
    setDocJson(document);
    setText(markdown);
    textDirty = true;
    setSaveState("dirty");
    schedule();
  };

  const retry = async () => {
    if (saveState() === "error") {
      textDirty = true;
      await flush();
    }
  };

  return {
    // state
    pages,
    trash,
    expanded,
    selectedId,
    page,
    title,
    text,
    docJson,
    saveState,
    error,
    showTrash,
    reloadToken,
    // actions
    setShowTrash,
    expand,
    refresh,
    refreshTrash,
    loadExpanded,
    toggleExpand,
    select,
    createPage,
    renameInTree,
    duplicatePage,
    deletePage,
    restorePage,
    purgePage,
    movePage,
    search,
    reload,
    onTitleInput,
    onDocChange,
    flush,
    retry,
    setError,
  };
}

export type PagesStore = ReturnType<typeof createPagesStore>;
