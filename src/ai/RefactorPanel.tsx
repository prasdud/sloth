import { open } from "@tauri-apps/plugin-dialog";
import { createEffect, createResource, createSignal, For, Show } from "solid-js";

import {
  applyPlan,
  buildRefactorPayload,
  isIncompletePlan,
  validatePlan,
  verifyPlanVerbatim,
  type OutlineItem,
  type RefactorPlan,
} from "../ai/refactor";
import { createAiNoticeGate, providerLabel } from "../ai/privacy";
import { preconditionReasons } from "../ai/preconditions";
import { PrivacyNotice } from "../ai/PrivacyNotice";
import { collectReviewBlocks, parseJsonlLines } from "../ai/review";
import { reanchorAnchor } from "../lib/anchors";
import { buildAiUnits, unitsWordCount } from "../ai/segments";
import { AI_RUN_BUSY, activeAiRun, beginAiRun, endAiRun } from "../ai/run";
import { provisionalLabels } from "../editor/labels";
import { toDomainError } from "../lib/errors";
import { ai, api, type PromptSettings } from "../lib/ipc";
import { isImeComposing } from "../lib/keyboard";
import { Button } from "../ui/Button";
import { EmptyState, PanelHeader, PanelSection } from "../ui/Panel";
import { Notice } from "../ui/Notice";
import { countLabel, LoadingLine, Spinner } from "../ai/AiFeedback";

const ROLE_LABEL: Record<string, string> = {
  core_thesis: "Core thesis",
  go_deeper: "Go deeper",
  tangent: "Tangent",
  unverified: "Unverified",
};

const FLAG_BORDER: Record<string, string> = {
  core_thesis: "border-accent",
  go_deeper: "border-warning",
  unverified: "border-danger",
  tangent: "border-ink-muted",
};

const FLAG_TEXT: Record<string, string> = {
  core_thesis: "text-accent",
  go_deeper: "text-warning",
  unverified: "text-danger",
  tangent: "text-ink-muted",
};

export function RefactorPanel(props: {
  pageId: string;
  pageTitle: string;
  docJson: string;
  keyRevision: number;
  onClose: () => void;
  onApply: (docJson: string) => Promise<boolean>;
  onInsertBlock: (blockJson: string) => void;
  onFlagBlocks: (
    roles: Record<string, "core_thesis" | "go_deeper" | "tangent" | "unverified">,
  ) => void;
  onScrollToBlock: (blockId: string) => void;
  labelActions: {
    accept: (blockId: string) => void;
    reject: (blockId: string) => void;
    edit: (blockId: string, text: string) => void;
  };
}) {
  const [cuts, { refetch: refetchCuts }] = createResource(() =>
    api.cutsList(props.pageId),
  );
  const [annotations, { refetch: refetchAnnotations }] = createResource(() =>
    api.annotationsList(props.pageId),
  );
  const [prompts] = createResource<{ refactor: PromptSettings }>(() => ai.prompts());
  const [keyStatus] = createResource(
    () => props.keyRevision,
    () => ai.keyStatus(),
  );
  const [aiSettings] = createResource(() => ai.settings());
  const notice = createAiNoticeGate();

  const [plan, setPlan] = createSignal<RefactorPlan | null>(null);
  const [errors, setErrors] = createSignal<string[]>([]);
  const [failed, setFailed] = createSignal(false);
  const [running, setRunning] = createSignal(false);
  const [received, setReceived] = createSignal(0);
  const [note, setNote] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);

  const units = () => buildAiUnits(props.docJson);
  const unitMap = () => new Map(units().map((unit) => [unit.unitId, unit] as const));
  const runReason = () =>
    preconditionReasons({
      keyConfigured: keyStatus.error
        ? false
        : keyStatus()
          ? keyStatus()!.configured
          : null,
      unitCount: units().length,
      wordCount: unitsWordCount(units()),
      activeAiRun: activeAiRun(),
    }).refactor;
  const incomplete = () => !failed() && plan() === null && isIncompletePlan(errors());
  const labels = () => provisionalLabels(props.docJson);
  const flags = () =>
    (annotations() ?? []).filter(
      (annotation) => annotation.kind === "flag" && annotation.status === "open",
    );
  const loadingCuts = () => cuts.loading && cuts() === undefined;
  const loadingAnnotations = () => annotations.loading && annotations() === undefined;

  const publishFlags = () => {
    const marks: Record<string, "core_thesis" | "go_deeper" | "tangent" | "unverified"> =
      {};
    for (const flag of flags()) {
      marks[flag.blockId] = flag.role as
        "core_thesis" | "go_deeper" | "tangent" | "unverified";
    }
    props.onFlagBlocks(marks);
  };

  createEffect(() => {
    if (annotations()) publishFlags();
  });

  const unitText = (unitId: string) =>
    unitMap().get(unitId)?.text.trim() ?? "(missing unit)";
  const groupText = (unitIds: string[]) => unitIds.map(unitText).join(" ");
  const previewText = (text: string, max = 140) => {
    const flat = text.replace(/\s+/g, " ").trim();
    return flat.length > max ? `${flat.slice(0, max).trimEnd()}…` : flat;
  };

  const keptOrder = (current: RefactorPlan) =>
    current.outline.flatMap((item) =>
      item.kind === "paragraph"
        ? item.unitIds
        : item.kind === "block"
          ? [item.unitId]
          : [],
    );
  const reordered = (current: RefactorPlan) => {
    const kept = new Set(keptOrder(current));
    const source = units()
      .filter((unit) => kept.has(unit.unitId))
      .map((unit) => unit.unitId);
    return keptOrder(current).join("\u0000") !== source.join("\u0000");
  };
  const groupBadge = (current: RefactorPlan, item: OutlineItem): string | null => {
    if (item.kind !== "paragraph") return null;
    const entries = item.unitIds
      .map((unitId) => unitMap().get(unitId))
      .filter((unit): unit is NonNullable<typeof unit> => unit !== undefined);
    if (entries.length === 0) return null;
    const blockId = entries[0]!.blockId;
    if (entries.some((unit) => unit.blockId !== blockId)) return "Regrouped";
    const sourceUnits = units().filter(
      (unit) => unit.blockId === blockId && unit.type === "paragraph" && !unit.atomic,
    );
    const indexes = item.unitIds.map((unitId) =>
      sourceUnits.findIndex((unit) => unit.unitId === unitId),
    );
    const consecutive = indexes.every(
      (index, position) =>
        index >= 0 && (position === 0 || index === indexes[position - 1]! + 1),
    );
    if (!consecutive) return "Moved";
    const groupsWithBlock = current.outline.filter(
      (entry) =>
        entry.kind === "paragraph" &&
        entry.unitIds.some((unitId) => unitMap().get(unitId)?.blockId === blockId),
    ).length;
    const cutFromBlock = current.cuts.some(
      (unitId) => unitMap().get(unitId)?.blockId === blockId,
    );
    if (groupsWithBlock > 1 || cutFromBlock) return "Split";
    return null;
  };

  const run = async () => {
    setNote(null);
    setErrors([]);
    setFailed(false);
    setPlan(null);

    const built = buildRefactorPayload(props.pageTitle, props.docJson);
    if (built.tooLong) {
      setErrors([
        `This page is ${built.words.toLocaleString()} words; Refactor is capped at 15,000.`,
      ]);
      return;
    }
    if (!keyStatus()?.configured) {
      setErrors(["Add a DeepSeek key in Settings before refactoring."]);
      return;
    }
    const systemPrompt = prompts()?.refactor.text;
    if (!systemPrompt) {
      setErrors(["The refactor prompt could not be loaded."]);
      return;
    }

    if (!(await notice.ensure())) return;

    if (!beginAiRun("refactor")) {
      setErrors([AI_RUN_BUSY]);
      return;
    }
    setRunning(true);
    setReceived(0);

    let buffer = "";
    let objects: unknown[] = [];
    let rejected: Array<{ line: string; reason: string }> = [];
    const failures: string[] = [];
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
            setReceived(objects.length);
          } else if (event.type === "failed") {
            const message = toDomainError({
              code: event.code,
              message: event.message,
            }).message;
            if (!failures.includes(message)) failures.push(message);
          } else if (event.type === "cancelled") {
            cancelled = true;
          }
        },
      );

      if (failures.length > 0) {
        setErrors(failures);
        setFailed(true);
        return;
      }

      if (cancelled) {
        setNote("Cancelled. Nothing changed.");
        return;
      }

      const tail = parseJsonlLines(`${buffer}\n`);
      objects = objects.concat(tail.objects);
      rejected = rejected.concat(tail.rejected);

      const validation = validatePlan(objects, built.units);
      setErrors([...validation.errors, ...rejected.map((line) => line.reason)]);
      setPlan(validation.plan);
      if (validation.plan) {
        const kept = validation.plan.outline.reduce(
          (count, item) =>
            count +
            (item.kind === "paragraph"
              ? item.unitIds.length
              : item.kind === "block"
                ? 1
                : 0),
          0,
        );
        setNote(`Plan ready: ${kept} segments kept, ${validation.plan.cuts.length} cut.`);
      }
    } catch (caught) {
      if (cancelled) {
        setNote("Cancelled. Nothing changed.");
      } else {
        setErrors([toDomainError(caught).message]);
        setFailed(true);
      }
    } finally {
      endAiRun();
      setRunning(false);
    }
  };

  const apply = async () => {
    const current = plan();
    if (!current) return;

    setBusy(true);
    setErrors([]);
    try {
      // Snapshot before anything changes, then check that every kept block is
      // byte-identical before the editor sees the new document.
      const snapshot = await api.versionCreate(props.pageId, "ai_apply");

      const applied = applyPlan(props.docJson, current);
      const check = verifyPlanVerbatim(props.docJson, applied.docJson, current);
      if (!check.ok) {
        throw new Error("the plan would rewrite text; refusing to apply");
      }

      const saved = await props.onApply(applied.docJson);
      if (!saved) {
        throw new Error("the change could not be saved, so it was rolled back");
      }

      // Cut rows and flags are written only after the document is safely on
      // disk, so a failed save cannot leave a pile for an edit that never
      // happened.
      if (applied.cutBlocks.length > 0) {
        await api.cutsCreate(props.pageId, applied.cutBlocks, snapshot.id);
      }
      await api.flagsReplace(props.pageId, applied.flags);

      const existing = annotations() ?? (await api.annotationsList(props.pageId));
      const openComments = existing.filter(
        (annotation) => annotation.kind === "comment" && annotation.status === "open",
      );
      const appliedBlocks = collectReviewBlocks(applied.docJson);
      const updates = [];
      for (const annotation of openComments) {
        const next = reanchorAnchor(appliedBlocks, {
          blockId: annotation.blockId,
          quote: annotation.quote,
          prefix: annotation.prefix,
          suffix: annotation.suffix,
        });
        if (
          next &&
          (next.blockId !== annotation.blockId ||
            next.prefix !== annotation.prefix ||
            next.suffix !== annotation.suffix)
        ) {
          updates.push({ id: annotation.id, ...next });
        }
      }
      if (updates.length > 0) {
        await api.annotationsReanchor(props.pageId, updates);
      }

      setPlan(null);
      setNote("Applied. ⌘Z undoes it; cuts are in the pile below.");
      await refetchCuts();
      await refetchAnnotations();
      publishFlags();
    } catch (caught) {
      setErrors([toDomainError(caught).message]);
    } finally {
      setBusy(false);
    }
  };

  const restoreCut = async (id: string) => {
    setBusy(true);
    try {
      const cut = await api.cutRestore(id);
      props.onInsertBlock(cut.blockJson);
      await refetchCuts();
      setNote("Block restored at the end of the page.");
    } catch (caught) {
      setErrors([toDomainError(caught).message]);
    } finally {
      setBusy(false);
    }
  };

  const exportCuts = async () => {
    const destination = await open({ directory: true, multiple: false });
    if (!destination || Array.isArray(destination)) return;
    try {
      const path = await api.cutsExport(props.pageId, destination);
      setNote(`Cut pile written to ${path}`);
    } catch (caught) {
      setErrors([toDomainError(caught).message]);
    }
  };

  const noteVariant = () => {
    const value = note() ?? "";
    return value.startsWith("Plan ready") || value.startsWith("Applied")
      ? ("success" as const)
      : ("neutral" as const);
  };

  return (
    <aside
      class="panel-enter flex w-80 min-w-60 max-w-[min(480px,100%)] shrink-0 resize-x flex-col overflow-hidden border-l border-line bg-surface/60"
      aria-label="Refactor"
    >
      <PanelHeader title="Refactor" onClose={props.onClose} />

      <div class="flex flex-wrap items-center gap-2 px-4 py-2.5">
        <Button
          variant="solid"
          disabled={running() || runReason() !== null}
          title={running() ? undefined : (runReason() ?? undefined)}
          onClick={() => void run()}
        >
          {running() ? "Planning…" : "Run Refactor"}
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
              {received() > 0
                ? `${countLabel(received(), "item")} received`
                : "Listening for a plan…"}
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

      <Show
        when={incomplete()}
        fallback={
          <Show when={errors().length > 0 || failed()}>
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
                      onClick={() => void run()}
                    >
                      Retry
                    </Button>
                  </Show>
                }
              >
                <div class="space-y-1">
                  <For each={errors()}>
                    {(message) => <p class="break-words">{message}</p>}
                  </For>
                </div>
              </Notice>
            </div>
          </Show>
        }
      >
        <div class="px-3 pb-2">
          <Notice
            variant="danger"
            class="rounded-lg border"
            action={
              <Button
                variant="ghost"
                size="sm"
                disabled={running() || runReason() !== null}
                onClick={() => void run()}
              >
                Retry
              </Button>
            }
          >
            The model returned an incomplete plan. Run Refactor again.
          </Notice>
          <details class="mt-1.5 rounded-lg border border-line/70 bg-canvas/50 px-3 py-2 text-xs text-ink-muted">
            <summary class="cursor-pointer text-[11px] font-medium">Details</summary>
            <For each={errors()}>
              {(message) => <p class="mt-1 break-words leading-relaxed">{message}</p>}
            </For>
          </details>
        </div>
      </Show>

      <div class="min-h-0 flex-1 overflow-y-auto">
        <Show when={labels().length > 0}>
          <PanelSection title="AI labels to review">
            <p class="mb-2.5 text-xs leading-relaxed text-ink-muted">
              Accept keeps the heading. Editing makes it your text. Reject deletes it.
            </p>
            <For each={labels()}>
              {(label) => (
                <div class="mb-2 rounded-lg border border-accent/40 bg-accent/5 p-2">
                  <input
                    class="w-full rounded-md border border-line bg-canvas px-2 py-1 text-[13px] outline-none focus:border-accent"
                    value={label.text}
                    aria-label={`Edit AI label: ${label.text}`}
                    onKeyDown={(event) => {
                      if (isImeComposing(event)) return;
                      if (event.key === "Enter") {
                        event.preventDefault();
                        props.labelActions.edit(label.blockId, event.currentTarget.value);
                      }
                    }}
                    onBlur={(event) => {
                      if (event.currentTarget.value.trim() !== label.text) {
                        props.labelActions.edit(label.blockId, event.currentTarget.value);
                      }
                    }}
                  />
                  <div class="mt-1.5 flex items-center gap-1">
                    <button
                      type="button"
                      class="rounded-md px-2 py-1 text-[11px] font-medium text-accent transition-colors hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                      onClick={() => props.labelActions.accept(label.blockId)}
                      aria-label={`Accept AI label: ${label.text}`}
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      class="rounded-md px-2 py-1 text-[11px] font-medium text-danger transition-colors hover:bg-danger/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-danger"
                      onClick={() => props.labelActions.reject(label.blockId)}
                      aria-label={`Reject AI label: ${label.text}`}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}
            </For>
          </PanelSection>
        </Show>

        <Show when={running() && plan() === null}>
          <div
            class="flex flex-col items-center gap-2 px-4 py-8 text-center text-xs leading-relaxed text-ink-muted"
            role="status"
            aria-live="polite"
          >
            <Spinner class="text-accent" />
            <p>
              {received() > 0
                ? `${countLabel(received(), "item")} received`
                : "Listening for a plan…"}
            </p>
          </div>
        </Show>

        <Show when={plan() === null && !running() && !incomplete()}>
          <EmptyState
            title={failed() ? "No plan yet" : "Preview a refactor"}
            description="Run Refactor to see a proposed outline, flags, and a cut pile before anything changes. It only moves, cuts, and labels your blocks — it never writes prose."
          />
        </Show>

        <Show when={plan()}>
          {(current) => (
            <PanelSection
              title="Proposed outline"
              actions={
                <Show when={reordered(current())}>
                  <span class="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent">
                    Reordered
                  </span>
                </Show>
              }
            >
              <ol class="space-y-1.5">
                <For each={current().outline}>
                  {(item) => (
                    <li>
                      <Show when={item.kind === "label"}>
                        <div
                          class="border-l-2 border-accent pl-2.5"
                          classList={{
                            "ml-4": item.kind === "label" && item.level === 3,
                          }}
                        >
                          <p
                            class={
                              item.kind === "label" && item.level === 3
                                ? "text-xs leading-snug font-medium text-ink"
                                : "text-[13px] leading-snug font-semibold text-ink"
                            }
                          >
                            {item.kind === "label" ? item.text : ""}
                            <span class="ml-1.5 rounded bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                              H{item.kind === "label" ? item.level : ""} · AI label
                            </span>
                          </p>
                        </div>
                      </Show>

                      <Show when={item.kind === "paragraph" ? item : null}>
                        {(paragraph) => (
                          <details class="rounded-lg border border-line/70 bg-surface/60 px-2.5 py-2">
                            <summary class="cursor-pointer">
                              <div class="flex items-start gap-2">
                                <span class="line-clamp-2 min-w-0 flex-1 text-xs leading-relaxed text-ink-muted">
                                  {previewText(groupText(paragraph().unitIds))}
                                </span>
                                <Show when={groupBadge(current(), item)}>
                                  {(badge) => (
                                    <span class="shrink-0 rounded-full bg-line/80 px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                                      {badge()}
                                    </span>
                                  )}
                                </Show>
                              </div>
                            </summary>
                            <ul class="mt-2 space-y-1 border-l border-line pl-2.5">
                              <For each={paragraph().unitIds}>
                                {(unitId) => (
                                  <li class="text-xs leading-relaxed text-ink-muted">
                                    {unitText(unitId)}
                                  </li>
                                )}
                              </For>
                            </ul>
                          </details>
                        )}
                      </Show>

                      <Show when={item.kind === "block" ? item : null}>
                        {(block) => (
                          <details class="rounded-lg border border-line/70 bg-surface/60 px-2.5 py-2">
                            <summary class="cursor-pointer">
                              <div class="flex items-start gap-2">
                                <span class="line-clamp-2 min-w-0 flex-1 text-xs leading-relaxed text-ink-muted">
                                  {previewText(unitText(block().unitId))}
                                </span>
                                <span class="shrink-0 rounded-full bg-line/80 px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                                  Block
                                </span>
                              </div>
                            </summary>
                            <p class="mt-2 border-l border-line pl-2.5 text-xs leading-relaxed text-ink-muted">
                              {unitText(block().unitId)}
                            </p>
                          </details>
                        )}
                      </Show>
                    </li>
                  )}
                </For>
              </ol>

              <Show when={current().flags.length > 0}>
                <div class="mt-3">
                  <h4 class="mb-1.5 text-[11px] font-semibold text-ink-muted">
                    Flags ({current().flags.length})
                  </h4>
                  <div class="space-y-1.5">
                    <For each={current().flags}>
                      {(flag) => (
                        <p
                          class={`border-l-2 pl-2.5 text-xs leading-relaxed text-ink-muted ${FLAG_BORDER[flag.role] ?? "border-ink-muted"}`}
                        >
                          <span
                            class={`font-medium ${FLAG_TEXT[flag.role] ?? "text-ink-muted"}`}
                          >
                            {ROLE_LABEL[flag.role] ?? flag.role}:
                          </span>{" "}
                          {flag.reason}
                        </p>
                      )}
                    </For>
                  </div>
                </div>
              </Show>

              <Show when={current().cuts.length > 0}>
                <div class="mt-3">
                  <h4 class="mb-1.5 text-[11px] font-semibold text-ink-muted">
                    To cut ({current().cuts.length})
                  </h4>
                  <div class="space-y-1.5">
                    <For each={current().cuts}>
                      {(unitId) => (
                        <details class="rounded-lg border border-line/70 bg-surface/60 px-2.5 py-2">
                          <summary class="cursor-pointer">
                            <span class="line-clamp-2 block text-xs leading-relaxed text-ink-muted">
                              {previewText(unitText(unitId))}
                            </span>
                          </summary>
                          <p class="mt-2 border-l border-line pl-2.5 text-xs leading-relaxed text-ink-muted">
                            {unitText(unitId)}
                          </p>
                        </details>
                      )}
                    </For>
                  </div>
                </div>
              </Show>
            </PanelSection>
          )}
        </Show>

        <Show when={loadingAnnotations()}>
          <PanelSection title="Flags in the gutter">
            <LoadingLine label="Loading…" />
          </PanelSection>
        </Show>

        <Show when={flags().length > 0}>
          <PanelSection title={`Flags in the gutter (${flags().length})`}>
            <For each={flags()}>
              {(flag) => (
                <button
                  type="button"
                  class={`mt-1 block w-full border-l-2 pl-2.5 text-left text-xs leading-relaxed text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${FLAG_BORDER[flag.role] ?? "border-ink-muted"}`}
                  onClick={() => props.onScrollToBlock(flag.blockId)}
                  title="Jump to the flagged block"
                >
                  <span class={`font-medium ${FLAG_TEXT[flag.role] ?? "text-ink-muted"}`}>
                    {ROLE_LABEL[flag.role] ?? flag.role}:
                  </span>{" "}
                  {flag.reason}
                </button>
              )}
            </For>
          </PanelSection>
        </Show>

        <PanelSection
          title={`Cut pile (${cuts()?.length ?? 0})`}
          actions={
            <Show when={(cuts()?.length ?? 0) > 0}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void exportCuts()}
                aria-label="Export cut pile"
              >
                Export
              </Button>
            </Show>
          }
        >
          <Show
            when={loadingCuts()}
            fallback={
              <Show
                when={(cuts()?.length ?? 0) > 0}
                fallback={
                  <p class="text-xs leading-relaxed text-ink-muted">Nothing cut yet.</p>
                }
              >
                <For each={cuts()}>
                  {(cut) => (
                    <div class="mt-2 border-l-2 border-line pl-2.5">
                      <p class="text-[13px] leading-relaxed text-ink-muted">{cut.text}</p>
                      <button
                        type="button"
                        class="mt-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent/10 disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                        disabled={busy()}
                        onClick={() => void restoreCut(cut.id)}
                      >
                        Restore
                      </button>
                    </div>
                  )}
                </For>
              </Show>
            }
          >
            <LoadingLine label="Loading…" />
          </Show>
        </PanelSection>
      </div>

      <Show when={plan()}>
        <div class="shrink-0 border-t border-line bg-surface/95 px-4 py-3">
          <Button
            variant="solid"
            class="w-full"
            disabled={busy()}
            onClick={() => void apply()}
          >
            {busy() ? "Applying…" : "Apply plan"}
          </Button>
          <p class="mt-1.5 text-center text-[11px] leading-relaxed text-ink-muted">
            Saves a version first. Kept segments are checked word-for-word.
          </p>
        </div>
      </Show>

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
