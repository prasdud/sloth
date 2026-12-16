import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  Show,
} from "solid-js";

import {
  buildReviewPayload,
  noSuggestionsNote,
  orphanedComments,
  parseJsonlLines,
  validateReview,
  type ReviewComment,
} from "../ai/review";
import { createAiNoticeGate, providerLabel } from "../ai/privacy";
import { buildAiUnits } from "../ai/segments";
import { resolveQuoteInText, type CommentAnchor } from "../lib/anchors";
import { preconditionReasons } from "../ai/preconditions";
import { PrivacyNotice } from "../ai/PrivacyNotice";
import { AI_RUN_BUSY, activeAiRun, beginAiRun, endAiRun } from "../ai/run";
import { toDomainError } from "../lib/errors";
import {
  ai,
  api,
  type Annotation,
  type AnnotationStatus,
  type NewComment,
  type Prompts,
} from "../lib/ipc";
import { Button } from "../ui/Button";
import { Dialog, DialogActions } from "../ui/Dialog";
import { EmptyState, PanelHeader, PanelSection } from "../ui/Panel";
import { Notice } from "../ui/Notice";
import { countLabel, LoadingLine, Spinner } from "../ai/AiFeedback";

const ROLE_LABEL: Record<string, string> = {
  inaccurate: "Inaccurate",
  off_topic: "Off topic",
  needs_source: "Needs source",
  weak_claim: "Weak claim",
};

const ROLE_STYLE: Record<string, string> = {
  inaccurate: "bg-danger/15 text-danger",
  off_topic: "bg-warning/15 text-warning",
  needs_source: "bg-accent/15 text-accent",
  weak_claim: "bg-line/80 text-ink-muted",
};

function CommentCard(props: {
  role: string;
  quote: string;
  reason: string;
  unanchored?: boolean;
  selected?: boolean;
  onSelect?: () => void;
  onResolve?: () => void;
  onDismiss?: () => void;
}) {
  const body = () => (
    <>
      <Show when={props.quote}>
        <p class="border-l-2 border-line pl-2.5 text-xs leading-relaxed text-ink-muted">
          “{props.quote}”
        </p>
      </Show>
      <p class="mt-1.5 text-[13px] leading-relaxed text-ink">{props.reason}</p>
    </>
  );

  return (
    <article
      class="rounded-lg border bg-surface p-3 transition-colors"
      classList={{
        "border-accent/50 bg-accent/5": props.selected === true,
        "border-line/80": props.selected !== true,
      }}
    >
      <div class="flex flex-wrap items-center gap-1.5">
        <span
          class="rounded-full px-2 py-0.5 text-[11px] font-medium"
          classList={{ [ROLE_STYLE[props.role] ?? "bg-line text-ink-muted"]: true }}
        >
          {ROLE_LABEL[props.role] ?? props.role}
        </span>
        <Show when={props.unanchored}>
          <span class="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning">
            Unanchored
          </span>
        </Show>
      </div>

      <Show when={props.onSelect} fallback={<div class="mt-2">{body()}</div>}>
        <button
          type="button"
          class="mt-2 block w-full rounded-md text-left transition-colors hover:bg-line/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          onClick={() => props.onSelect?.()}
        >
          {body()}
        </button>
      </Show>

      <Show when={props.onResolve && props.onDismiss}>
        <div class="mt-2 flex items-center gap-1 border-t border-line/60 pt-2">
          <button
            type="button"
            class="rounded-md px-2 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:bg-line/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={() => props.onResolve?.()}
          >
            Resolve
          </button>
          <button
            type="button"
            class="rounded-md px-2 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:bg-line/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={() => props.onDismiss?.()}
          >
            Dismiss
          </button>
        </div>
      </Show>
    </article>
  );
}

export function ReviewPanel(props: {
  pageId: string;
  pageTitle: string;
  docJson: string;
  keyRevision: number;
  inline?: boolean;
  onClose: () => void;
  onHighlights: (comments: CommentAnchor[]) => void;
  onSelectComment?: (comment: CommentAnchor) => void;
}) {
  const [annotations, { refetch }] = createResource(() =>
    api.annotationsList(props.pageId),
  );
  const [prompts] = createResource<Prompts>(() => ai.prompts());
  const [keyStatus] = createResource(
    () => props.keyRevision,
    () => ai.keyStatus(),
  );
  const [aiSettings] = createResource(() => ai.settings());
  const notice = createAiNoticeGate();

  const [running, setRunning] = createSignal(false);
  const [streamed, setStreamed] = createSignal<ReviewComment[]>([]);
  const [skipped, setSkipped] = createSignal(0);
  const [note, setNote] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [failed, setFailed] = createSignal(false);
  const [confirmRerun, setConfirmRerun] = createSignal(false);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);

  const blocks = () => buildReviewPayload(props.pageTitle, props.docJson);
  const units = () => buildAiUnits(props.docJson);
  const runReason = () =>
    preconditionReasons({
      keyConfigured: keyStatus.error
        ? false
        : keyStatus()
          ? keyStatus()!.configured
          : null,
      unitCount: units().length,
      wordCount: blocks().words,
      activeAiRun: activeAiRun(),
    }).review;
  const open = () =>
    (annotations() ?? []).filter((annotation) => annotation.status === "open");
  const orphans = () => orphanedComments(open(), blocks().payload.blocks);
  const loadingAnnotations = () => annotations.loading && annotations() === undefined;

  const toAnchor = (annotation: Annotation): CommentAnchor => ({
    id: annotation.id,
    blockId: annotation.blockId,
    quote: annotation.quote,
    prefix: annotation.prefix,
    suffix: annotation.suffix,
  });

  const refreshHighlights = (list: Annotation[]) => {
    props.onHighlights(
      list.filter((annotation) => annotation.status === "open").map(toAnchor),
    );
  };

  createEffect(() => {
    const list = annotations();
    if (list) refreshHighlights(list);
  });

  const blockText = createMemo(
    () => new Map(blocks().payload.blocks.map((block) => [block.blockId, block.text])),
  );
  const isUnanchored = (annotation: Annotation) => {
    const quote = annotation.quote.trim();
    if (quote === "") return false;
    const text = blockText().get(annotation.blockId);
    if (text === undefined) return false;
    return resolveQuoteInText(text, quote, annotation.prefix, annotation.suffix) === null;
  };

  const run = async () => {
    setError(null);
    setNote(null);
    setFailed(false);
    const built = blocks();

    if (built.tooLong) {
      setError(
        `This page is ${built.words.toLocaleString()} words; Review is capped at 15,000. Split it first.`,
      );
      return;
    }
    if (!keyStatus()?.configured) {
      setError("Add a DeepSeek key in Settings before running a review.");
      return;
    }
    const systemPrompt = prompts()?.review.text;
    if (!systemPrompt) {
      setError("The review prompt could not be loaded.");
      return;
    }

    if (!(await notice.ensure())) return;

    if (!beginAiRun("review")) {
      setError(AI_RUN_BUSY);
      return;
    }
    setRunning(true);
    setStreamed([]);
    setSkipped(0);
    setSelectedId(null);

    let buffer = "";
    let objects: unknown[] = [];
    let rejected: Array<{ line: string; reason: string }> = [];
    let failure: string | null = null;
    let cancelled = false;

    try {
      await ai.stream(
        { system: systemPrompt, payload: JSON.stringify(built.payload) },
        (event) => {
          if (event.type === "line") {
            buffer += `${event.line}\n`;
            const parsed = parseJsonlLines(buffer);
            objects = objects.concat(parsed.objects);
            rejected = rejected.concat(parsed.rejected);
            buffer = parsed.rest;
            if (parsed.objects.length > 0) {
              setStreamed(
                validateReview(objects, built.payload.blocks, built.words).comments,
              );
            }
          } else if (event.type === "failed") {
            if (failure === null) {
              failure = toDomainError({
                code: event.code,
                message: event.message,
              }).message;
            }
          } else if (event.type === "cancelled") {
            cancelled = true;
          }
        },
      );

      if (failure !== null) {
        setError(failure);
        setFailed(true);
        return;
      }

      const tail = parseJsonlLines(`${buffer}\n`);
      objects = objects.concat(tail.objects);
      rejected = rejected.concat(tail.rejected);

      const validation = validateReview(objects, built.payload.blocks, built.words);
      const totalSkipped = rejected.length + validation.rejected.length;
      const comments: NewComment[] = validation.comments.map((comment) => ({
        blockId: comment.blockId,
        role: comment.role,
        reason: comment.reason,
        quote: comment.quote,
        prefix: comment.prefix,
        suffix: comment.suffix,
      }));

      if (cancelled && comments.length === 0) {
        setNote("Cancelled. No comments were added.");
        return;
      }

      setSkipped(totalSkipped);

      if (comments.length === 0) {
        setNote(noSuggestionsNote(totalSkipped));
        return;
      }

      const saved = await api.annotationsReplace(props.pageId, comments);
      refreshHighlights(saved);

      if (cancelled) {
        setNote(
          `Cancelled. Kept ${comments.length} comment${comments.length === 1 ? "" : "s"} received so far.`,
        );
      } else if (validation.overCap) {
        setNote(
          "The model returned more comments than allowed; the extra ones were dropped.",
        );
      } else if (totalSkipped > 0) {
        setNote(
          `Kept ${comments.length} comment${comments.length === 1 ? "" : "s"} and skipped ${totalSkipped} invalid line${totalSkipped === 1 ? "" : "s"}.`,
        );
      } else {
        setNote(
          `Review complete: ${comments.length} comment${comments.length === 1 ? "" : "s"}.`,
        );
      }

      await refetch();
    } catch (caught) {
      if (cancelled) {
        setNote("Cancelled. No comments were added.");
      } else {
        setError(toDomainError(caught).message);
        setFailed(true);
      }
    } finally {
      setStreamed([]);
      endAiRun();
      setRunning(false);
    }
  };

  const setStatus = async (id: string, status: AnnotationStatus) => {
    try {
      await api.annotationSetStatus(id, status);
      const next = (annotations() ?? []).map((annotation) =>
        annotation.id === id ? { ...annotation, status } : annotation,
      );
      refreshHighlights(next);
      await refetch();
    } catch (caught) {
      setError(toDomainError(caught).message);
    }
  };

  const requestRun = () => {
    if (open().length > 0) {
      setConfirmRerun(true);
      return;
    }
    void run();
  };

  const confirmRerunNow = async () => {
    setConfirmRerun(false);
    await run();
  };

  const noteVariant = () =>
    note()?.startsWith("Review complete") ? ("success" as const) : ("neutral" as const);
  const showSkippedNotice = () =>
    skipped() > 0 && (note() === null || !/skip/i.test(note() ?? ""));

  return (
    <>
      <aside
        class={
          props.inline
            ? "panel-enter flex max-h-[45vh] w-full shrink-0 flex-col overflow-hidden border-b border-line bg-surface/60"
            : "panel-enter flex w-80 min-w-60 max-w-[min(480px,100%)] shrink-0 resize-x flex-col overflow-hidden border-l border-line bg-surface/60"
        }
        aria-label="Review comments"
      >
        <PanelHeader title="Review" onClose={props.onClose} />

        <div class="flex flex-wrap items-center gap-2 px-4 py-2.5">
          <Button
            variant="solid"
            disabled={running() || runReason() !== null}
            title={running() ? undefined : (runReason() ?? undefined)}
            onClick={() => requestRun()}
          >
            {running() ? "Reviewing…" : open().length > 0 ? "Run again" : "Run Review"}
          </Button>
          <Show when={running()}>
            <Button variant="ghost" onClick={() => void ai.cancel()}>
              Cancel
            </Button>
            <span
              class="flex min-w-0 items-center gap-1.5 text-[11px] leading-relaxed text-ink-muted"
              role="status"
              aria-live="polite"
            >
              <Spinner class="text-accent" />
              <span class="truncate">
                {streamed().length > 0
                  ? `${countLabel(streamed().length, "suggestion")} received`
                  : "Listening for suggestions…"}
              </span>
            </span>
          </Show>
        </div>

        <Show when={!running() && runReason()}>
          {(message) => (
            <div class="px-3 pb-2">
              <Notice variant="warning" class="rounded-lg border">
                {message()}
              </Notice>
            </div>
          )}
        </Show>

        <Show when={note()}>
          {(message) => (
            <div class="px-3 pb-2">
              <Notice variant={noteVariant()} class="rounded-lg border">
                {message()}
              </Notice>
            </div>
          )}
        </Show>

        <Show when={showSkippedNotice()}>
          <div class="px-3 pb-2">
            <Notice variant="warning" class="rounded-lg border">
              {countLabel(skipped(), "invalid line")} skipped.
            </Notice>
          </div>
        </Show>

        <Show when={error()}>
          {(message) => (
            <div class="px-3 pb-2">
              <Notice
                variant="danger"
                class="rounded-lg border"
                action={
                  <Show when={failed()}>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={running() || runReason() !== null}
                      onClick={() => requestRun()}
                    >
                      Retry
                    </Button>
                  </Show>
                }
              >
                {message()}
              </Notice>
            </div>
          )}
        </Show>

        <div class="min-h-0 flex-1 overflow-y-auto">
          <Show when={!loadingAnnotations()} fallback={<LoadingLine label="Loading…" />}>
            <Show
              when={running() || open().length > 0}
              fallback={
                <EmptyState
                  title="No open comments"
                  description="Run Review to have the model point at problems in your draft. It never changes your text."
                />
              }
            >
              <Show
                when={running()}
                fallback={
                  <div class="space-y-2 p-3">
                    <For each={open()}>
                      {(comment) => (
                        <CommentCard
                          role={comment.role}
                          quote={comment.quote}
                          reason={comment.reason}
                          unanchored={isUnanchored(comment)}
                          selected={selectedId() === comment.id}
                          onSelect={() => {
                            setSelectedId(comment.id);
                            props.onSelectComment?.(toAnchor(comment));
                          }}
                          onResolve={() => void setStatus(comment.id, "resolved")}
                          onDismiss={() => void setStatus(comment.id, "dismissed")}
                        />
                      )}
                    </For>
                  </div>
                }
              >
                <Show
                  when={streamed().length > 0}
                  fallback={
                    <div
                      class="flex flex-col items-center gap-2 px-4 py-8 text-center text-xs leading-relaxed text-ink-muted"
                      role="status"
                      aria-live="polite"
                    >
                      <Spinner class="text-accent" />
                      <p>Listening for suggestions…</p>
                    </div>
                  }
                >
                  <div class="space-y-2 p-3">
                    <For each={streamed()}>
                      {(comment) => (
                        <CommentCard
                          role={comment.role}
                          quote={comment.quote}
                          reason={comment.reason}
                          unanchored={comment.unanchored}
                        />
                      )}
                    </For>
                  </div>
                </Show>
              </Show>
            </Show>

            <Show when={orphans().length > 0}>
              <PanelSection title={`Orphaned comments (${orphans().length})`}>
                <p class="text-xs leading-relaxed text-ink-muted">
                  These blocks were deleted or rewritten, so the comments cannot be
                  anchored. They are kept, not silently dropped.
                </p>
                <For each={orphans()}>
                  {(comment) => (
                    <p class="mt-1.5 text-xs leading-relaxed text-ink-muted">
                      <span class="font-medium text-ink">
                        {ROLE_LABEL[comment.role] ?? comment.role}:
                      </span>{" "}
                      {comment.reason}
                    </p>
                  )}
                </For>
              </PanelSection>
            </Show>
          </Show>
        </div>

        <Show when={notice.open()}>
          <PrivacyNotice
            provider={providerLabel(aiSettings()?.provider ?? "deepseek")}
            baseUrl={aiSettings()?.baseUrl ?? "the configured base URL"}
            onConfirm={() => void notice.confirm()}
            onCancel={notice.cancel}
          />
        </Show>
      </aside>

      <Show when={confirmRerun()}>
        <Dialog
          title="Run Review again?"
          description="Running Review again replaces the open comments. Resolved and dismissed comments are kept."
          onClose={() => setConfirmRerun(false)}
        >
          <DialogActions>
            <Button variant="ghost" onClick={() => setConfirmRerun(false)}>
              Cancel
            </Button>
            <Button variant="solid" onClick={() => void confirmRerunNow()}>
              Replace comments
            </Button>
          </DialogActions>
        </Dialog>
      </Show>
    </>
  );
}
