import {
  createMemo,
  createResource,
  createSignal,
  onCleanup,
  onMount,
  Show,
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
import { HistoryPanel } from "./HistoryPanel";
import type { PagesStore } from "./store";
import type { SaveState } from "./store";

const STATE_LABEL: Record<SaveState, string> = {
  saved: "Saved",
  dirty: "Unsaved",
  saving: "Saving…",
  error: "Save failed",
};

export function PageView(props: {
  store: PagesStore;
  readOnly: boolean;
  keyRevision: number;
}) {
  const [focusMode, setFocusMode] = createSignal(false);
  const [narrow, setNarrow] = createSignal(window.innerWidth < 1000);
  const [historyOpen, setHistoryOpen] = createSignal(false);
  const [reviewOpen, setReviewOpen] = createSignal(false);
  const [commentAnchors, setCommentAnchors] = createSignal<CommentAnchor[]>([]);
  const [activeCommentId, setActiveCommentId] = createSignal<string | null>(null);
  const [refactorOpen, setRefactorOpen] = createSignal(false);
  const [flagBlocks, setFlagBlocks] = createSignal<
    Record<string, "core_thesis" | "go_deeper" | "tangent" | "unverified">
  >({});
  const [keyStatus] = createResource(
    () => props.keyRevision,
    () => ai.keyStatus(),
  );
  let editorApi: EditorApi | undefined;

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

  const toggleReview = () => {
    if (reviewReason() !== null) return;
    setReviewOpen((open) => !open);
  };
  const toggleRefactor = () => {
    if (refactorReason() !== null) return;
    setRefactorOpen((open) => !open);
  };

  onMount(() => {
    const updateWidth = () => setNarrow(window.innerWidth < 1000);
    updateWidth();
    window.addEventListener("resize", updateWidth);
    window.addEventListener("sloth:review", toggleReview);
    window.addEventListener("sloth:refactor", toggleRefactor);
    onCleanup(() => window.removeEventListener("resize", updateWidth));
    onCleanup(() => window.removeEventListener("sloth:review", toggleReview));
    onCleanup(() => window.removeEventListener("sloth:refactor", toggleRefactor));
  });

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
            if (isImeComposing(event)) return;
            if (event.key === "Enter") {
              event.preventDefault();
              document.querySelector<HTMLElement>(".sloth-prose")?.focus();
            }
          }}
        />

        <button
          class="shrink-0 rounded px-1.5 py-0.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-50"
          classList={{
            "bg-accent/15 text-ink": refactorOpen(),
            "text-ink-muted hover:bg-line/60 hover:text-ink": !refactorOpen(),
          }}
          title={refactorReason() ?? "Refactor (⌘⇧F)"}
          aria-disabled={refactorReason() !== null}
          aria-expanded={refactorOpen()}
          disabled={refactorReason() !== null}
          onClick={toggleRefactor}
        >
          Refactor
        </button>

        <button
          class="shrink-0 rounded px-1.5 py-0.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-50"
          classList={{
            "bg-accent/15 text-ink": reviewOpen(),
            "text-ink-muted hover:bg-line/60 hover:text-ink": !reviewOpen(),
          }}
          title={reviewReason() ?? "Review (⌘⇧R)"}
          aria-disabled={reviewReason() !== null}
          aria-expanded={reviewOpen()}
          disabled={reviewReason() !== null}
          onClick={toggleReview}
        >
          Review
        </button>

        <button
          class="shrink-0 rounded px-1.5 py-0.5 text-[11px]"
          classList={{
            "bg-accent/15 text-ink": historyOpen(),
            "text-ink-muted hover:bg-line/60 hover:text-ink": !historyOpen(),
          }}
          title="Version history"
          aria-expanded={historyOpen()}
          onClick={() => setHistoryOpen((open) => !open)}
        >
          History
        </button>

        <button
          class="shrink-0 rounded px-1.5 py-0.5 text-[11px]"
          classList={{
            "bg-accent/15 text-ink": focusMode(),
            "text-ink-muted hover:bg-line/60 hover:text-ink": !focusMode(),
          }}
          title="Focus mode: dim everything but the current block"
          aria-pressed={focusMode()}
          onClick={() => setFocusMode((value) => !value)}
        >
          Focus
        </button>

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
          <div
            class="mx-10 mt-3 flex items-start gap-3 rounded-md border border-danger/40 bg-danger/8 px-3 py-2"
            role="alert"
          >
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

      <Show when={narrow() && reviewOpen() && props.store.page()}>
        {(page) => (
          <details open class="shrink-0">
            <summary class="cursor-pointer border-b border-line bg-surface/60 px-10 py-1.5 text-[11px] font-medium uppercase tracking-wide text-ink-muted">
              Review comments
            </summary>
            <ReviewPanel
              pageId={page().id}
              pageTitle={props.store.title()}
              docJson={props.store.docJson()}
              keyRevision={props.keyRevision}
              inline
              onHighlights={setCommentAnchors}
              onSelectComment={(anchor) => {
                setActiveCommentId(anchor.id);
                editorApi?.scrollToComment(anchor);
              }}
              onClose={() => {
                setReviewOpen(false);
                setActiveCommentId(null);
              }}
            />
          </details>
        )}
      </Show>

      <div class="flex min-h-0 flex-1">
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

        <Show when={historyOpen() && props.store.page()}>
          {(page) => (
            <HistoryPanel
              pageId={page().id}
              onClose={() => setHistoryOpen(false)}
              onRestored={() => void props.store.reload()}
            />
          )}
        </Show>

        <Show when={refactorOpen() && props.store.page()}>
          {(page) => (
            <RefactorPanel
              pageId={page().id}
              pageTitle={props.store.title()}
              docJson={props.store.docJson()}
              keyRevision={props.keyRevision}
              onClose={() => setRefactorOpen(false)}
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
          )}
        </Show>

        <Show when={!narrow() && reviewOpen() && props.store.page()}>
          {(page) => (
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
              onClose={() => {
                setReviewOpen(false);
                setActiveCommentId(null);
              }}
            />
          )}
        </Show>
      </div>

      <div class="border-t border-line px-10 py-1.5 text-[10px] text-ink-muted">
        Slash <span class="font-mono">/</span> for blocks · autosaves after 500 ms · ⌘S
        saves now
      </div>
    </div>
  );
}
