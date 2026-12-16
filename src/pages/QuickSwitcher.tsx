import { createEffect, createSignal, For, on, onCleanup, Show } from "solid-js";

import { toDomainError } from "../lib/errors";
import type { SearchHit } from "../lib/ipc";
import { isImeComposing } from "../lib/keyboard";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { Notice } from "../ui/Notice";
import { EmptyState } from "../ui/Panel";
import type { PagesStore } from "./store";

const optionId = (index: number) => `quick-switcher-option-${index}`;

export function QuickSwitcher(props: { store: PagesStore; onClose: () => void }) {
  const [query, setQuery] = createSignal("");
  const [hits, setHits] = createSignal<SearchHit[]>([]);
  const [highlighted, setHighlighted] = createSignal(0);
  const [searching, setSearching] = createSignal(false);
  const [searchError, setSearchError] = createSignal<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request = 0;

  const recent = (): SearchHit[] =>
    [...props.store.pages()]
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      .slice(0, 8)
      .map((page) => ({ pageId: page.id, title: page.title, excerpt: "" }));

  const isSearch = () => query().trim() !== "";

  createEffect(
    on(query, (value) => {
      if (timer !== undefined) clearTimeout(timer);
      const current = ++request;

      if (value.trim() === "") {
        setSearching(false);
        setSearchError(null);
        setHits(recent());
        setHighlighted(0);
        return;
      }

      setSearching(true);
      setSearchError(null);
      timer = setTimeout(async () => {
        try {
          const results = await props.store.search(value, 20);
          if (current === request) {
            setHits(results);
            setHighlighted(0);
            setSearching(false);
            setSearchError(null);
          }
        } catch (caught) {
          if (current === request) {
            setHits([]);
            setSearchError(toDomainError(caught).message);
            setSearching(false);
          }
        }
      }, 120);
    }),
  );

  onCleanup(() => {
    if (timer !== undefined) clearTimeout(timer);
  });

  const choose = (hit: SearchHit | undefined) => {
    if (!hit) return;
    props.onClose();
    void props.store.select(hit.pageId);
  };

  const moveHighlight = (next: number) => {
    const clamped = Math.max(0, Math.min(next, hits().length - 1));
    setHighlighted(clamped);
    document.getElementById(optionId(clamped))?.scrollIntoView?.({ block: "nearest" });
  };

  return (
    <Modal
      label="Quick switcher"
      class="flex max-h-[min(32rem,calc(100vh-2rem))] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl"
      onClose={props.onClose}
    >
      <div class="flex shrink-0 items-center gap-2.5 border-b border-line px-3.5">
        <Icon name="search" size={16} class="text-ink-muted" />
        <input
          data-autofocus
          class="min-w-0 flex-1 bg-transparent py-3 text-sm text-ink outline-none placeholder:text-ink-muted"
          placeholder="Search pages…"
          aria-label="Search pages"
          aria-controls="quick-switcher-results"
          aria-expanded={true}
          aria-activedescendant={hits().length > 0 ? optionId(highlighted()) : undefined}
          aria-autocomplete="list"
          role="combobox"
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (isImeComposing(event)) {
              if (event.key === "Escape") event.stopPropagation();
              return;
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              moveHighlight(highlighted() + 1);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              moveHighlight(highlighted() - 1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              choose(hits()[highlighted()]);
            }
          }}
        />
      </div>

      <div
        class="min-h-0 flex-1 overflow-y-auto py-1"
        id="quick-switcher-results"
        role="listbox"
        aria-label="Pages"
      >
        <Show when={searchError()}>
          {(message) => (
            <Notice variant="danger" class="m-3 rounded-lg border">
              Search failed. {message()}
            </Notice>
          )}
        </Show>

        <Show when={!searchError()}>
          <Show
            when={!searching()}
            fallback={
              <div
                class="flex items-center gap-2 px-4 py-6 text-xs text-ink-muted"
                role="status"
                aria-live="polite"
              >
                <Icon name="search" size={14} class="animate-pulse" />
                Searching…
              </div>
            }
          >
            <Show
              when={hits().length > 0}
              fallback={
                <EmptyState
                  title={isSearch() ? "No matches." : "No pages yet."}
                  description={
                    isSearch()
                      ? "Try a different word or phrase."
                      : "Create a page to see it here."
                  }
                  class="!py-6"
                />
              }
            >
              <p
                class="px-4 pb-1 pt-2 text-[11px] font-semibold text-ink-muted"
                role="presentation"
              >
                {isSearch() ? "Matching pages" : "Recent pages"}
              </p>
              <For each={hits()}>
                {(hit, index) => (
                  <button
                    id={optionId(index())}
                    type="button"
                    class="flex w-full items-start gap-2.5 px-4 py-2 text-left transition-colors"
                    classList={{
                      "bg-accent/10": index() === highlighted(),
                      "hover:bg-line/40": index() !== highlighted(),
                    }}
                    role="option"
                    aria-selected={index() === highlighted()}
                    tabIndex={-1}
                    onMouseEnter={() => setHighlighted(index())}
                    onMouseMove={() => setHighlighted(index())}
                    onClick={() => choose(hit)}
                  >
                    <Icon name="file" size={15} class="mt-0.5 text-ink-muted" />
                    <span class="min-w-0 flex-1">
                      <span class="block truncate text-[13px] font-medium text-ink">
                        {hit.title || "Untitled"}
                      </span>
                      <Show when={hit.excerpt}>
                        <span class="mt-0.5 block truncate text-xs text-ink-muted">
                          {hit.excerpt}
                        </span>
                      </Show>
                    </span>
                  </button>
                )}
              </For>
            </Show>
          </Show>
        </Show>
      </div>

      <div class="flex shrink-0 items-center gap-3 border-t border-line px-4 py-2 text-[11px] text-ink-muted">
        <span>↑↓ move</span>
        <span>↵ open</span>
        <span>esc close</span>
      </div>
    </Modal>
  );
}
