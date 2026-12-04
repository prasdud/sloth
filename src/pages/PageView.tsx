import { Show } from "solid-js";

import type { SaveState } from "./store";
import type { PagesStore } from "./store";

const STATE_LABEL: Record<SaveState, string> = {
  saved: "Saved",
  dirty: "Unsaved",
  saving: "Saving…",
  error: "Save failed",
};

export function PageView(props: { store: PagesStore; readOnly: boolean }) {
  let textRef: HTMLTextAreaElement | undefined;

  const error = () => props.store.error();
  const isConflict = () => error()?.code === "conflict";

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="flex items-center gap-3 px-10 pt-2">
        <input
          class="min-w-0 flex-1 bg-transparent text-2xl font-semibold tracking-tight outline-none placeholder:text-ink-muted/60"
          value={props.store.title()}
          placeholder="Untitled"
          aria-label="Page title"
          disabled={props.readOnly}
          onBlur={() => void props.store.flush()}
          onInput={(event) => props.store.onTitleInput(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              textRef?.focus();
            }
          }}
        />
        <span
          class="shrink-0 text-[11px] text-ink-muted"
          classList={{ "text-danger": props.store.saveState() === "error" }}
          aria-live="polite"
        >
          {STATE_LABEL[props.store.saveState()]}
        </span>
      </div>

      <Show when={error()}>
        {(domain) => (
          <div class="mx-10 mt-3 flex items-start gap-3 rounded-md border border-danger/40 bg-danger/8 px-3 py-2">
            <div class="min-w-0 flex-1">
              <p class="text-xs font-medium text-danger">
                {isConflict()
                  ? "This page was saved somewhere else."
                  : "Something went wrong."}
              </p>
              <p class="mt-0.5 truncate text-[11px] text-ink-muted">{domain().message}</p>
            </div>
            <button
              class="shrink-0 rounded border border-line px-2 py-1 text-[11px] hover:bg-line/50"
              onClick={() => void props.store.retry()}
            >
              {isConflict() ? "Retry" : "Try again"}
            </button>
          </div>
        )}
      </Show>

      <Show when={props.readOnly}>
        <p class="mx-10 mt-3 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-[11px] text-ink">
          Recovery mode: this library is read-only. Your pages are safe; export them
          before making changes elsewhere.
        </p>
      </Show>

      <textarea
        ref={(element) => {
          textRef = element;
        }}
        class="mx-auto mt-6 min-h-0 w-full max-w-[72ch] flex-1 resize-none bg-transparent px-10 pb-16 text-[15px] leading-7 outline-none placeholder:text-ink-muted/60"
        value={props.store.text()}
        placeholder="Start dumping your thoughts…"
        aria-label="Page body"
        spellcheck
        disabled={props.readOnly}
        onBlur={() => void props.store.flush()}
        onInput={(event) => props.store.onTextInput(event.currentTarget.value)}
      />

      <div class="border-t border-line px-10 py-1.5 text-[10px] text-ink-muted">
        Markdown editing · autosaves after 500 ms · ⌘S saves now
      </div>
    </div>
  );
}
