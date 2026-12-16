import { createResource, createSignal, For, onCleanup, Show } from "solid-js";

import { toDomainError } from "../lib/errors";
import { api, type BlockDiff, type VersionDetail, type VersionSummary } from "../lib/ipc";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Notice, type NoticeVariant } from "../ui/Notice";
import { EmptyState, PanelHeader, PanelSection } from "../ui/Panel";

const SOURCE_LABEL: Record<VersionSummary["source"], string> = {
  autosave: "Autosave",
  manual: "Saved",
  ai_apply: "AI apply",
  restore: "Restore",
  import: "Import",
};

const MIN_WIDTH = 288;
const MAX_WIDTH = 560;
const DEFAULT_WIDTH = 320;

export function HistoryPanel(props: {
  pageId: string;
  onClose: () => void;
  onRestored: () => void;
}) {
  const [width, setWidth] = createSignal(DEFAULT_WIDTH);
  const [versions, { refetch }] = createResource(() => api.versionsList(props.pageId));
  const [selected, setSelected] = createSignal<VersionDetail | null>(null);
  const [diff, setDiff] = createSignal<BlockDiff | null>(null);
  const [currentMarkdown, setCurrentMarkdown] = createSignal<string | null>(null);
  const [comparison, setComparison] = createSignal<"version" | "current">("version");
  const [inspecting, setInspecting] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [restoring, setRestoring] = createSignal(false);
  const [notice, setNotice] = createSignal<{
    variant: NoticeVariant;
    message: string;
  } | null>(null);

  const busy = () => inspecting() || saving() || restoring();

  let dragCleanup: (() => void) | undefined;
  onCleanup(() => dragCleanup?.());

  const clampWidth = (value: number) => {
    const max = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth));
    return Math.round(Math.min(Math.max(value, MIN_WIDTH), max));
  };

  const startResize = (event: PointerEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width();
    const onMove = (moveEvent: PointerEvent) => {
      setWidth(clampWidth(startWidth + (startX - moveEvent.clientX)));
    };
    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      dragCleanup = undefined;
    };
    dragCleanup?.();
    dragCleanup = stop;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  const inspect = async (version: VersionSummary) => {
    setInspecting(true);
    setNotice(null);
    try {
      const currentPromise =
        typeof api.pageGet === "function"
          ? api.pageGet(props.pageId).catch(() => null)
          : Promise.resolve(null);
      const [detail, difference, current] = await Promise.all([
        api.versionGet(version.id),
        api.versionDiff(props.pageId, version.id),
        currentPromise,
      ]);
      setSelected(detail);
      setDiff(difference);
      setCurrentMarkdown(current?.markdownCache ?? null);
      setComparison("version");
    } catch (caught) {
      setNotice({ variant: "danger", message: toDomainError(caught).message });
    } finally {
      setInspecting(false);
    }
  };

  const saveVersion = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await api.versionCreate(props.pageId);
      await refetch();
      setNotice({ variant: "success", message: "Version saved." });
    } catch (caught) {
      setNotice({ variant: "danger", message: toDomainError(caught).message });
    } finally {
      setSaving(false);
    }
  };

  const restore = async (version: VersionDetail) => {
    setRestoring(true);
    setNotice(null);
    try {
      await api.versionRestore(version.id);
      props.onRestored();
      await refetch();
      setSelected(null);
      setDiff(null);
      setCurrentMarkdown(null);
      setNotice({
        variant: "success",
        message: "Restored. The previous state is saved as a version.",
      });
    } catch (caught) {
      setNotice({ variant: "danger", message: toDomainError(caught).message });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <aside
      class="panel-enter relative flex min-h-0 max-w-full shrink-0 flex-col border-l border-line bg-surface/60"
      style={{ width: `${width()}px` }}
      aria-label="Version history"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize version history"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width()}
        tabIndex={0}
        class="absolute inset-y-0 left-0 z-10 w-1.5 -translate-x-1/2 cursor-col-resize transition-colors hover:bg-accent/40 focus-visible:bg-accent/50"
        onPointerDown={startResize}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            setWidth(clampWidth(width() + 16));
          } else if (event.key === "ArrowRight") {
            event.preventDefault();
            setWidth(clampWidth(width() - 16));
          }
        }}
      />

      <PanelHeader
        title="History"
        onClose={props.onClose}
        actions={
          <Button
            variant="secondary"
            disabled={saving()}
            onClick={() => void saveVersion()}
          >
            {saving() ? "Saving…" : "Save version"}
          </Button>
        }
      />

      <Show when={notice()}>
        {(current) => (
          <Notice variant={current().variant} class="mx-4 mt-3 rounded-lg border">
            {current().message}
          </Notice>
        )}
      </Show>

      <div class="min-h-0 flex-1 overflow-y-auto">
        <PanelSection title="Versions">
          <Show
            when={!versions.loading}
            fallback={
              <div
                class="flex items-center gap-2 py-3 text-xs text-ink-muted"
                role="status"
                aria-live="polite"
              >
                <Icon name="history" size={14} />
                Loading versions…
              </div>
            }
          >
            <Show
              when={!versions.error}
              fallback={
                <Notice
                  variant="danger"
                  class="rounded-lg border"
                  action={
                    <Button variant="ghost" onClick={() => void refetch()}>
                      Retry
                    </Button>
                  }
                >
                  Could not load versions: {resourceErrorMessage(versions.error)}
                </Notice>
              }
            >
              <Show
                when={(versions() ?? []).length > 0}
                fallback={
                  <EmptyState
                    title="No versions yet"
                    description="Save a version to keep a snapshot you can return to."
                    class="!px-1 !py-4"
                  />
                }
              >
                <ul class="-mx-2 space-y-0.5">
                  <For each={versions()}>
                    {(version) => {
                      const active = () => selected()?.id === version.id;
                      return (
                        <li>
                          <button
                            type="button"
                            class="flex w-full items-start justify-between gap-3 rounded-lg border-l-2 px-2.5 py-2 text-left transition-colors disabled:opacity-60"
                            classList={{
                              "border-accent bg-accent/10": active(),
                              "border-transparent hover:bg-line/40": !active(),
                            }}
                            aria-pressed={active()}
                            disabled={restoring()}
                            onClick={() => void inspect(version)}
                          >
                            <span class="min-w-0">
                              <span class="block text-[13px] font-medium text-ink">
                                {SOURCE_LABEL[version.source]}
                              </span>
                              <span class="mt-0.5 block text-xs text-ink-muted">
                                {formatTime(version.createdAt)}
                              </span>
                            </span>
                            <span class="flex shrink-0 items-center gap-1.5 pt-0.5 text-xs text-ink-muted">
                              {formatSize(version.sizeBytes)}
                              <Show
                                when={active()}
                                fallback={<Icon name="chevron-right" size={13} />}
                              >
                                <Icon name="check" size={13} class="text-accent" />
                              </Show>
                            </span>
                          </button>
                        </li>
                      );
                    }}
                  </For>
                </ul>
              </Show>
            </Show>
          </Show>
        </PanelSection>

        <Show when={inspecting()}>
          <div
            class="flex items-center gap-2 px-4 py-3 text-xs text-ink-muted"
            role="status"
            aria-live="polite"
          >
            <Icon name="history" size={14} />
            Loading version…
          </div>
        </Show>

        <Show when={selected()}>
          {(version) => (
            <PanelSection
              title="Preview"
              actions={
                <div
                  class="flex rounded-md border border-line p-0.5"
                  role="tablist"
                  aria-label="Compare version with current page"
                >
                  <button
                    type="button"
                    role="tab"
                    id="history-tab-version"
                    aria-selected={comparison() === "version"}
                    aria-controls="history-preview-panel"
                    class="rounded px-2 py-0.5 text-xs transition-colors"
                    classList={{
                      "bg-accent/12 font-medium text-ink": comparison() === "version",
                      "text-ink-muted hover:text-ink": comparison() !== "version",
                    }}
                    onClick={() => setComparison("version")}
                  >
                    This version
                  </button>
                  <button
                    type="button"
                    role="tab"
                    id="history-tab-current"
                    aria-selected={comparison() === "current"}
                    aria-controls="history-preview-panel"
                    class="rounded px-2 py-0.5 text-xs transition-colors"
                    classList={{
                      "bg-accent/12 font-medium text-ink": comparison() === "current",
                      "text-ink-muted hover:text-ink": comparison() !== "current",
                    }}
                    onClick={() => setComparison("current")}
                  >
                    Current
                  </button>
                </div>
              }
            >
              <div
                id="history-preview-panel"
                role="tabpanel"
                aria-labelledby={`history-tab-${comparison()}`}
              >
                <Show
                  when={comparison() === "version"}
                  fallback={
                    <Show
                      when={currentMarkdown() !== null}
                      fallback={
                        <Notice variant="warning" class="rounded-lg border">
                          Current page text could not be loaded for comparison.
                        </Notice>
                      }
                    >
                      <pre class="whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 font-mono text-xs leading-relaxed text-ink">
                        {currentMarkdown()!.trim() || "(empty)"}
                      </pre>
                    </Show>
                  }
                >
                  <pre class="whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-3 font-mono text-xs leading-relaxed text-ink">
                    {version().markdownCache.trim() || "(empty)"}
                  </pre>
                </Show>

                <Show when={diff()}>
                  {(summary) => (
                    <p class="mt-2 text-xs leading-relaxed text-ink-muted">
                      Compared with now:{" "}
                      <span class="font-medium text-ink">+{summary().added}</span> blocks
                      added,{" "}
                      <span class="font-medium text-ink">−{summary().removed}</span>{" "}
                      removed.
                    </p>
                  )}
                </Show>
              </div>
            </PanelSection>
          )}
        </Show>
      </div>

      <Show when={selected()}>
        {(version) => (
          <div class="shrink-0 border-t border-line bg-surface px-4 py-3">
            <Button
              variant="solid"
              size="md"
              class="w-full"
              disabled={busy()}
              onClick={() => void restore(version())}
            >
              {restoring() ? "Restoring…" : "Restore this version"}
            </Button>
            <p class="mt-1.5 text-xs leading-relaxed text-ink-muted">
              The current text is saved as a version first, so restoring is undoable.
            </p>
          </div>
        )}
      </Show>
    </aside>
  );
}

function resourceErrorMessage(error: unknown): string {
  if (error instanceof Error && error.cause !== undefined) {
    return toDomainError(error.cause).message;
  }
  return toDomainError(error).message;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
