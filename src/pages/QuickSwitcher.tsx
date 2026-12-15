import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";

import type { SearchHit } from "../lib/ipc";
import { isImeComposing } from "../lib/keyboard";
import type { PagesStore } from "./store";

export function QuickSwitcher(props: { store: PagesStore; onClose: () => void }) {
  const [query, setQuery] = createSignal("");
  const [hits, setHits] = createSignal<SearchHit[]>([]);
  const [highlighted, setHighlighted] = createSignal(0);
  let inputRef: HTMLInputElement | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request = 0;

  const recent = (): SearchHit[] =>
    [...props.store.pages()]
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      .slice(0, 8)
      .map((page) => ({ pageId: page.id, title: page.title, excerpt: "" }));

  createEffect(() => {
    if (inputRef) inputRef.focus();

    const value = query();
    if (timer !== undefined) clearTimeout(timer);

    if (value.trim() === "") {
      setHits(recent());
      setHighlighted(0);
      return;
    }

    timer = setTimeout(async () => {
      const current = ++request;
      try {
        const results = await props.store.search(value, 20);
        if (current === request) {
          setHits(results);
          setHighlighted(0);
        }
      } catch {
        if (current === request) setHits([]);
      }
    }, 120);
  });

  onCleanup(() => {
    if (timer !== undefined) clearTimeout(timer);
  });

  const choose = (hit: SearchHit | undefined) => {
    if (!hit) return;
    props.onClose();
    void props.store.select(hit.pageId);
  };

  return (
    <div
      class="fixed inset-0 z-40 flex items-start justify-center bg-black/30 pt-[18vh]"
      onClick={props.onClose}
      role="presentation"
    >
      <div
        class="w-full max-w-lg overflow-hidden rounded-xl border border-line bg-surface shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label="Quick switcher"
        onClick={(event) => event.stopPropagation()}
      >
        <input
          ref={(element) => {
            inputRef = element;
          }}
          class="w-full border-b border-line bg-transparent px-4 py-3 text-sm outline-none placeholder:text-ink-muted"
          placeholder="Search pages…"
          aria-label="Search pages"
          aria-controls="quick-switcher-results"
          role="combobox"
          aria-expanded={hits().length > 0}
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (isImeComposing(event)) return;
            if (event.key === "Escape") {
              event.preventDefault();
              props.onClose();
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              setHighlighted((current) => Math.min(current + 1, hits().length - 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setHighlighted((current) => Math.max(current - 1, 0));
            } else if (event.key === "Enter") {
              event.preventDefault();
              choose(hits()[highlighted()]);
            }
          }}
        />

        <div
          class="max-h-80 overflow-y-auto py-1"
          id="quick-switcher-results"
          role="listbox"
          aria-label="Pages"
        >
          <Show
            when={hits().length > 0}
            fallback={
              <p class="px-4 py-6 text-center text-xs text-ink-muted">No matches.</p>
            }
          >
            <For each={hits()}>
              {(hit, index) => (
                <button
                  class="block w-full px-4 py-1.5 text-left hover:bg-line/50"
                  classList={{ "bg-line/60": index() === highlighted() }}
                  role="option"
                  aria-selected={index() === highlighted()}
                  tabIndex={-1}
                  onClick={() => choose(hit)}
                >
                  <span class="block truncate text-[13px]">{hit.title}</span>
                  <Show when={hit.excerpt}>
                    <span class="block truncate text-[11px] text-ink-muted">
                      {hit.excerpt}
                    </span>
                  </Show>
                </button>
              )}
            </For>
          </Show>
        </div>

        <div class="flex items-center gap-3 border-t border-line px-4 py-1.5 text-[10px] text-ink-muted">
          <span>↑↓ move</span>
          <span>↵ open</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}
