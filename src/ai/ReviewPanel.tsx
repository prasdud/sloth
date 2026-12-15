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
import { isImeComposing } from "../lib/keyboard";
import { Button } from "../ui/Button";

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
  weak_claim: "bg-line text-ink-muted",
};

function CommentCard(props: {
  role: string;
  quote: string;
  reason: string;
  unanchored?: boolean;
  onSelect?: () => void;
  onResolve?: () => void;
  onDismiss?: () => void;
}) {
  const select = () => props.onSelect?.();

  return (
    <article
      class="border-b border-line/60 px-3 py-2"
      classList={{ "cursor-pointer hover:bg-line/30": props.onSelect !== undefined }}
      role={props.onSelect ? "button" : undefined}
      tabIndex={props.onSelect ? 0 : undefined}
      onClick={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("button")) return;
        select();
      }}
      onKeyDown={(event) => {
        if (!props.onSelect || isImeComposing(event)) return;
        if (event.key === "Enter" || event.key === " ") {
          const target = event.target as HTMLElement | null;
          if (target?.closest("button")) return;
          event.preventDefault();
          select();
        }
      }}
    >
      <div class="flex items-center gap-1.5">
        <span
          class="rounded px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide"
          classList={{ [ROLE_STYLE[props.role] ?? "bg-line"]: true }}
        >
          {ROLE_LABEL[props.role] ?? props.role}
        </span>
        <Show when={props.unanchored}>
          <span class="rounded bg-warning/15 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-warning">
            Unanchored
          </span>
        </Show>
      </div>

      <Show when={props.quote}>
        <p class="mt-1 border-l-2 border-line pl-2 text-[11px] italic text-ink-muted">
          “{props.quote}”
        </p>
      </Show>

      <p class="mt-1 text-[11px] leading-relaxed">{props.reason}</p>

      <Show when={props.onResolve && props.onDismiss}>
        <div class="mt-1.5 flex gap-1">
          <button
            class="rounded px-1.5 py-0.5 text-[10px] text-ink-muted hover:bg-line/60 hover:text-ink"
            onClick={() => props.onResolve?.()}
          >
            Resolve
          </button>
          <button
            class="rounded px-1.5 py-0.5 text-[10px] text-ink-muted hover:bg-line/60 hover:text-ink"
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
  const [received, setReceived] = createSignal(0);
  const [streamed, setStreamed] = createSignal<ReviewComment[]>([]);
  const [skipped, setSkipped] = createSignal(0);
  const [note, setNote] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [failed, setFailed] = createSignal(false);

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
    setReceived(0);
    setStreamed([]);
    setSkipped(0);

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
            setReceived((count) => count + 1);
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

  const reRun = async () => {
    if (open().length > 0) {
      const confirmed = window.confirm(
        "Running Review again replaces the open comments. Resolved and dismissed comments are kept. Continue?",
      );
      if (!confirmed) return;
    }
    await run();
  };

  return (
    <aside
      class={
        props.inline
          ? "flex max-h-[45vh] w-full shrink-0 flex-col border-b border-line bg-surface/60"
          : "flex w-80 shrink-0 flex-col border-l border-line bg-surface/60"
      }
      aria-label="Review comments"
    >
      <div class="flex items-center justify-between border-b border-line px-3 py-2">
        <span class="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
          Review
        </span>
        <Button variant="ghost" onClick={props.onClose}>
          Close
        </Button>
      </div>

      <div class="flex items-center gap-2 border-b border-line px-3 py-2">
        <Button
          variant="solid"
          disabled={running() || runReason() !== null}
          title={running() ? undefined : (runReason() ?? undefined)}
          onClick={() => void reRun()}
        >
          {running() ? "Reviewing…" : open().length > 0 ? "Run again" : "Run Review"}
        </Button>
        <Show when={running()}>
          <Button variant="ghost" onClick={() => void ai.cancel()}>
            Cancel
          </Button>
          <span class="text-[10px] text-ink-muted" role="status" aria-live="polite">
            {received()} lines
          </span>
        </Show>
        <Show when={!running() && skipped() > 0}>
          <span class="text-[10px] text-ink-muted" role="status" aria-live="polite">
            {skipped()} skipped
          </span>
        </Show>
      </div>

      <Show when={!running() && runReason()}>
        {(message) => (
          <p class="border-b border-line px-3 py-1.5 text-[10px] text-warning">
            {message()}
          </p>
        )}
      </Show>
      <Show when={note()}>
        {(message) => (
          <p
            class="border-b border-line px-3 py-1.5 text-[10px] text-ink-muted"
            role="status"
            aria-live="polite"
          >
            {message()}
          </p>
        )}
      </Show>
      <Show when={error()}>
        {(message) => (
          <div class="flex items-start justify-between gap-2 border-b border-line px-3 py-1.5">
            <p class="min-w-0 break-words text-[10px] text-danger" role="alert">
              {message()}
            </p>
            <Show when={failed()}>
              <Button
                variant="ghost"
                disabled={running() || runReason() !== null}
                onClick={() => void reRun()}
              >
                Retry
              </Button>
            </Show>
          </div>
        )}
      </Show>

      <div class="min-h-0 flex-1 overflow-y-auto">
        <Show
          when={running() || open().length > 0}
          fallback={
            <p class="px-3 py-6 text-center text-xs leading-relaxed text-ink-muted">
              No open comments. Run Review to have the model point at problems. It never
              changes your text.
            </p>
          }
        >
          <Show
            when={running()}
            fallback={
              <For each={open()}>
                {(comment) => (
                  <CommentCard
                    role={comment.role}
                    quote={comment.quote}
                    reason={comment.reason}
                    unanchored={isUnanchored(comment)}
                    onSelect={() => props.onSelectComment?.(toAnchor(comment))}
                    onResolve={() => void setStatus(comment.id, "resolved")}
                    onDismiss={() => void setStatus(comment.id, "dismissed")}
                  />
                )}
              </For>
            }
          >
            <Show
              when={streamed().length > 0}
              fallback={
                <p class="px-3 py-6 text-center text-xs leading-relaxed text-ink-muted">
                  Waiting for comments…
                </p>
              }
            >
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
            </Show>
          </Show>
        </Show>

        <Show when={orphans().length > 0}>
          <div class="border-t border-line px-3 py-2">
            <p class="text-[10px] font-medium uppercase tracking-wide text-ink-muted">
              Orphaned comments
            </p>
            <p class="mt-1 text-[10px] leading-relaxed text-ink-muted">
              These blocks were deleted or rewritten, so the comments cannot be anchored.
              They are kept, not silently dropped.
            </p>
            <For each={orphans()}>
              {(comment) => (
                <p class="mt-1 text-[10px] text-ink-muted">
                  {ROLE_LABEL[comment.role] ?? comment.role}: {comment.reason}
                </p>
              )}
            </For>
          </div>
        </Show>
      </div>

      <p class="border-t border-line px-3 py-1.5 text-[10px] leading-relaxed text-ink-muted">
        Review never edits your prose. Comments are stored with the page.
      </p>

      <Show when={notice.open()}>
        <PrivacyNotice
          provider={providerLabel(aiSettings()?.provider ?? "deepseek")}
          baseUrl={aiSettings()?.baseUrl ?? "the configured base URL"}
          onConfirm={() => void notice.confirm()}
          onCancel={notice.cancel}
        />
      </Show>
    </aside>
  );
}
