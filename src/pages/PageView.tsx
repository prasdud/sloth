import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from "solid-js";

import { preconditionReasons } from "../ai/preconditions";
import { RefactorPanel } from "../ai/RefactorPanel";
import { ReviewPanel } from "../ai/ReviewPanel";
import { buildAiUnits, unitsWordCount } from "../ai/segments";
import { activeAiRun } from "../ai/run";

import { Editor, type EditorApi } from "../editor/Editor";
import type { CommentAnchor } from "../lib/anchors";
import { ai } from "../lib/ipc";
import { isImeComposing } from "../lib/keyboard";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Notice } from "../ui/Notice";
import { HistoryPanel } from "./HistoryPanel";
import type { PagesStore } from "./store";
import type { SaveState } from "./store";

const STATE_LABEL: Record<SaveState, string> = {
  saved: "Saved",
  dirty: "Unsaved",
  saving: "Saving…",
  error: "Save failed",
};

const SAVE_TONE: Record<SaveState, string> = {
  saved: "text-ink-muted/60",
  dirty: "font-medium text-warning",
  saving: "font-medium text-ink-muted",
  error: "font-medium text-danger",
};

type ActivePanel = "history" | "review" | "refactor";

/** Container width below which side panels become drawers over the editor. */
export const PAGE_COMPACT_BREAKPOINT = 760;

export function PageView(props: {
  store: PagesStore;
  readOnly: boolean;
  keyRevision: number;
}) {
  const [focusMode, setFocusMode] = createSignal(false);
  const [compact, setCompact] = createSignal(false);
  const [panelWidth, setPanelWidth] = createSignal(0);
  const [activePanel, setActivePanel] = createSignal<ActivePanel | null>(null);
  const [commentAnchors, setCommentAnchors] = createSignal<CommentAnchor[]>([]);
  const [activeCommentId, setActiveCommentId] = createSignal<string | null>(null);
  const [flagBlocks, setFlagBlocks] = createSignal<
    Record<string, "core_thesis" | "go_deeper" | "tangent" | "unverified">
  >({});
  const [keyStatus] = createResource(
    () => props.keyRevision,
    () => ai.keyStatus(),
  );
  let editorApi: EditorApi | undefined;
  let containerRef: HTMLDivElement | undefined;
  let panelRef: HTMLDivElement | undefined;

  const reasons = createMemo(() => {
    const units = buildAiUnits(props.store.docJson());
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
  const reviewReason = () => reasons().review;
  const refactorReason = () => reasons().refactor;

  const openPanel = (panel: ActivePanel | null) => {
    if (activePanel() === "review" && panel !== "review") {
      setActiveCommentId(null);
    }
    setActivePanel(panel);
  };
  const togglePanel = (panel: ActivePanel) => {
    openPanel(activePanel() === panel ? null : panel);
  };
  const toggleReview = () => {
    if (reviewReason() !== null) return;
    togglePanel("review");
  };
  const toggleRefactor = () => {
    if (refactorReason() !== null) return;
    togglePanel("refactor");
  };
  const closeReview = () => {
    openPanel(null);
  };

  onMount(() => {
    const element = containerRef;
    if (element) {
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
    }

    window.addEventListener("sloth:review", toggleReview);
    window.addEventListener("sloth:refactor", toggleRefactor);
    onCleanup(() => window.removeEventListener("sloth:review", toggleReview));
    onCleanup(() => window.removeEventListener("sloth:refactor", toggleRefactor));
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

  const panelButtonClass = (open: boolean) =>
    open ? "!border-accent/40 !bg-accent/10 !text-ink" : "";

  const error = () => props.store.error();
  const isConflict = () => error()?.code === "conflict";

  return (
    <div
      ref={(element) => {
        containerRef = element;
      }}
      class="relative flex min-h-0 flex-1 flex-col"
    >
      <header
        class={`panel-enter shrink-0 ${gutter()} pb-3 pt-4 transition-[padding] duration-[240ms] ease-[cubic-bezier(0.4,0,0.2,1)]`}
        style={titleOffset()}
      >
        <div class="mx-auto flex w-full max-w-[72ch] flex-wrap items-center gap-x-3 gap-y-2 text-base">
          <input
            class="min-w-[12rem] flex-1 basis-56 bg-transparent text-2xl font-semibold leading-tight tracking-tight outline-none placeholder:text-ink-muted/60 disabled:cursor-default"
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

          <div class="flex min-w-0 flex-wrap items-center justify-end gap-1">
            <Button
              variant="ghost"
              size="sm"
              class={panelButtonClass(activePanel() === "refactor")}
              title={refactorReason() ?? "Refactor (⌘⇧F)"}
              aria-disabled={refactorReason() !== null}
              aria-expanded={activePanel() === "refactor"}
              disabled={refactorReason() !== null}
              onClick={toggleRefactor}
            >
              <Icon name="refactor" size={14} />
              <span>Refactor</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              class={panelButtonClass(activePanel() === "review")}
              title={reviewReason() ?? "Review (⌘⇧R)"}
              aria-disabled={reviewReason() !== null}
              aria-expanded={activePanel() === "review"}
              disabled={reviewReason() !== null}
              onClick={toggleReview}
            >
              <Icon name="review" size={14} />
              <span>Review</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              class={panelButtonClass(activePanel() === "history")}
              title="Version history"
              aria-expanded={activePanel() === "history"}
              onClick={() => togglePanel("history")}
            >
              <Icon name="history" size={14} />
              <span>History</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              class={panelButtonClass(focusMode())}
              title="Focus mode: dim everything but the current block"
              aria-pressed={focusMode()}
              onClick={() => setFocusMode((value) => !value)}
            >
              <Icon name="focus" size={14} />
              <span>Focus</span>
            </Button>

            <span
              class={`ml-1 whitespace-nowrap text-[11px] ${SAVE_TONE[props.store.saveState()]}`}
              aria-live="polite"
            >
              {STATE_LABEL[props.store.saveState()]}
            </span>
          </div>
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
                        onClose={() => openPanel(null)}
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
                        onClose={closeReview}
                      />
                    </Match>

                    <Match when={panel() === "refactor"}>
                      <RefactorPanel
                        pageId={page().id}
                        pageTitle={props.store.title()}
                        docJson={props.store.docJson()}
                        keyRevision={props.keyRevision}
                        onClose={() => openPanel(null)}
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
