import {
  createEffect,
  createSignal,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from "solid-js";

import { Spinner } from "../ai/AiFeedback";
import { RefactorPanel } from "../ai/RefactorPanel";
import { ReviewPanel } from "../ai/ReviewPanel";

import { Editor, type EditorApi } from "../editor/Editor";
import type { CommentAnchor } from "../lib/anchors";
import { isImeComposing } from "../lib/keyboard";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Notice } from "../ui/Notice";
import { HistoryPanel } from "./HistoryPanel";
import type { PagesStore, SaveState } from "./store";

export type ActivePanel = "history" | "review" | "refactor";

/** Container width below which side panels become drawers over the editor. */
export const PAGE_COMPACT_BREAKPOINT = 760;

const SAVE_LABEL: Record<SaveState, string> = {
  saved: "Saved",
  dirty: "Unsaved changes",
  saving: "Saving…",
  error: "Save failed",
};

function SaveStatusBadge(props: { state: SaveState; panelWidth: number }) {
  return (
    <div
      class="pointer-events-auto absolute bottom-3 z-10 flex size-6 select-none items-center justify-center rounded-full"
      style={{ right: `${16 + props.panelWidth}px` }}
      title={SAVE_LABEL[props.state]}
      aria-label={SAVE_LABEL[props.state]}
      role="status"
      aria-live="polite"
      data-save-corner="bottom-right"
      data-save-state={props.state}
    >
      <Switch>
        <Match when={props.state === "saved"}>
          <Icon name="check" size={14} class="text-ink-muted/60" />
        </Match>
        <Match when={props.state === "dirty"}>
          <span class="size-2 animate-pulse rounded-full bg-warning" aria-hidden="true" />
        </Match>
        <Match when={props.state === "saving"}>
          <Spinner class="text-accent" />
        </Match>
        <Match when={props.state === "error"}>
          <Icon name="alert" size={14} class="text-danger" />
        </Match>
      </Switch>
    </div>
  );
}

export function PageView(props: {
  store: PagesStore;
  readOnly: boolean;
  keyRevision: number;
  activePanel?: ActivePanel | null;
  focusMode?: boolean;
  onClosePanel?: () => void;
}) {
  const [compact, setCompact] = createSignal(false);
  const [panelWidth, setPanelWidth] = createSignal(0);
  const [commentAnchors, setCommentAnchors] = createSignal<CommentAnchor[]>([]);
  const [activeCommentId, setActiveCommentId] = createSignal<string | null>(null);
  const [flagBlocks, setFlagBlocks] = createSignal<
    Record<string, "core_thesis" | "go_deeper" | "tangent" | "unverified">
  >({});
  let editorApi: EditorApi | undefined;
  let containerRef: HTMLDivElement | undefined;
  let panelRef: HTMLDivElement | undefined;

  const activePanel = () => props.activePanel ?? null;
  const focusMode = () => props.focusMode ?? false;
  const closePanel = () => props.onClosePanel?.();

  createEffect(() => {
    if (activePanel() !== "review") {
      setActiveCommentId(null);
    }
  });

  onMount(() => {
    const element = containerRef;
    if (!element) return;

    const update = (width: number) => {
      if (width > 0) setCompact(width < PAGE_COMPACT_BREAKPOINT);
    };
    update(element.getBoundingClientRect().width || element.clientWidth);

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        update(entry.contentRect.width || element.clientWidth);
      });
      observer.observe(element);
      onCleanup(() => observer.disconnect());
    }
  });

  // Keep the title column aligned with the writing column when a wide side
  // panel is open, including while the user resizes that panel.
  createEffect(() => {
    const open = activePanel();
    const element = panelRef;
    if (!open || compact() || !element) {
      setPanelWidth(0);
      return;
    }

    const update = (width: number) => setPanelWidth(Math.max(0, Math.round(width)));
    update(element.getBoundingClientRect().width || element.clientWidth);
    if (typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) update(entry.contentRect.width || element.clientWidth);
    });
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  });

  const gutter = () => (compact() ? "px-5" : "px-10");
  const titleOffset = () => ({ "margin-right": `${panelWidth()}px` });

  const error = () => props.store.error();
  const isConflict = () => error()?.code === "conflict";

  return (
    <div
      ref={(element) => {
        containerRef = element;
      }}
      class="relative flex min-h-0 flex-1 flex-col"
    >
      <SaveStatusBadge state={props.store.saveState()} panelWidth={panelWidth()} />

      <header
        class={`panel-enter shrink-0 ${gutter()} pb-1 pt-7 transition-[padding] duration-[240ms] ease-[cubic-bezier(0.4,0,0.2,1)]`}
        style={titleOffset()}
      >
        <div class="mx-auto w-full max-w-[72ch] text-base">
          <input
            class="block w-full bg-transparent text-center text-[2rem] font-bold leading-[1.2] tracking-[-0.025em] text-ink outline-none placeholder:text-ink-muted/60 disabled:cursor-default"
            value={props.store.title()}
            placeholder="Untitled"
            aria-label="Page title"
            disabled={props.readOnly}
            onBlur={() => void props.store.flush()}
            onInput={(event) => props.store.onTitleInput(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (isImeComposing(event)) return;
              if (event.key === "Enter") {
                event.preventDefault();
                document.querySelector<HTMLElement>(".sloth-prose")?.focus();
              }
            }}
          />
        </div>
      </header>

      <Show when={error() || props.readOnly}>
        <div class={`shrink-0 pt-3 ${gutter()}`} style={titleOffset()}>
          <div class="mx-auto w-full max-w-[72ch] space-y-2 text-base">
            <Show when={error()}>
              {(domain) => (
                <Notice
                  variant="danger"
                  class="rounded-lg border"
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void props.store.retry()}
                    >
                      {isConflict() ? "Retry" : "Try again"}
                    </Button>
                  }
                >
                  <p class="text-xs font-medium text-danger">
                    {isConflict()
                      ? "This page was saved somewhere else."
                      : "Something went wrong."}
                  </p>
                  <p class="mt-0.5 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-ink-muted">
                    {domain().message}
                  </p>
                </Notice>
              )}
            </Show>

            <Show when={props.readOnly}>
              <Notice variant="warning" class="rounded-lg border">
                <span class="text-xs leading-relaxed text-ink">
                  Recovery mode: this library is read-only. Your pages are safe; export
                  them before making changes elsewhere.
                </span>
              </Notice>
            </Show>
          </div>
        </div>
      </Show>

      <div class="relative flex min-h-0 flex-1">
        <div
          class={`flex min-h-0 min-w-0 flex-1 flex-col [&>div>div:first-child]:transition-[padding] [&>div>div:first-child]:duration-[240ms] [&>div>div:first-child]:ease-[cubic-bezier(0.4,0,0.2,1)] ${
            compact() ? "[&>div>div:first-child]:px-5" : "[&>div>div:first-child]:px-10"
          }`}
        >
          <Show when={props.store.page()}>
            {(page) => (
              <Editor
                pageId={page().id}
                docJson={props.store.docJson()}
                readOnly={props.readOnly}
                focusMode={focusMode()}
                reloadToken={props.store.reloadToken()}
                commentAnchors={commentAnchors()}
                activeCommentId={activeCommentId()}
                flagBlocks={flagBlocks()}
                onReady={(api) => {
                  editorApi = api;
                }}
                onChange={(document, markdown) =>
                  props.store.onDocChange(document, markdown)
                }
              />
            )}
          </Show>
        </div>

        <Show when={activePanel()}>
          {(panel) => (
            <Show when={props.store.page()}>
              {(page) => (
                <div
                  ref={(element) => {
                    panelRef = element;
                  }}
                  class="panel-enter flex min-h-0"
                  classList={{
                    "absolute inset-y-0 right-0 z-20 w-[min(22rem,90%)] min-w-0 border-l border-line bg-surface shadow-2xl [&>aside]:h-full [&>aside]:w-full [&>aside]:border-l-0":
                      compact(),
                    "relative shrink-0": !compact(),
                  }}
                >
                  <Switch>
                    <Match when={panel() === "history"}>
                      <HistoryPanel
                        pageId={page().id}
                        onClose={closePanel}
                        onRestored={() => void props.store.reload()}
                      />
                    </Match>

                    <Match when={panel() === "review"}>
                      <ReviewPanel
                        pageId={page().id}
                        pageTitle={props.store.title()}
                        docJson={props.store.docJson()}
                        keyRevision={props.keyRevision}
                        onHighlights={setCommentAnchors}
                        onSelectComment={(anchor) => {
                          setActiveCommentId(anchor.id);
                          editorApi?.scrollToComment(anchor);
                        }}
                        onClose={closePanel}
                      />
                    </Match>

                    <Match when={panel() === "refactor"}>
                      <RefactorPanel
                        pageId={page().id}
                        pageTitle={props.store.title()}
                        docJson={props.store.docJson()}
                        keyRevision={props.keyRevision}
                        onClose={closePanel}
                        onApply={async (docJson) => {
                          const before = props.store.docJson();
                          editorApi?.apply(docJson);

                          // The apply is one transaction; if it cannot be persisted,
                          // putting the previous document back keeps disk and screen in
                          // agreement.
                          const saved = await props.store.flush();
                          if (!saved) {
                            editorApi?.apply(before);
                            return false;
                          }
                          return true;
                        }}
                        onInsertBlock={(blockJson) => editorApi?.insertBlock(blockJson)}
                        labelActions={{
                          accept: (blockId) => editorApi?.labels.accept(blockId),
                          reject: (blockId) => editorApi?.labels.reject(blockId),
                          edit: (blockId, text) => editorApi?.labels.edit(blockId, text),
                        }}
                        onFlagBlocks={setFlagBlocks}
                        onScrollToBlock={(blockId) => editorApi?.scrollTo(blockId)}
                      />
                    </Match>
                  </Switch>
                </div>
              )}
            </Show>
          )}
        </Show>
      </div>
    </div>
  );
}
