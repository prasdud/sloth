import { createResource, createSignal, For, Show } from "solid-js";

import { toDomainError } from "../lib/errors";
import { api, type BlockDiff, type VersionDetail, type VersionSummary } from "../lib/ipc";
import { Button } from "../ui/Button";

const SOURCE_LABEL: Record<VersionSummary["source"], string> = {
  autosave: "Autosave",
  manual: "Saved",
  ai_apply: "AI apply",
  restore: "Restore",
  import: "Import",
};

export function HistoryPanel(props: {
  pageId: string;
  onClose: () => void;
  onRestored: () => void;
}) {
  const [versions, { refetch }] = createResource(() => api.versionsList(props.pageId));
  const [selected, setSelected] = createSignal<VersionDetail | null>(null);
  const [diff, setDiff] = createSignal<BlockDiff | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [note, setNote] = createSignal<string | null>(null);

  const inspect = async (version: VersionSummary) => {
    setBusy(true);
    setNote(null);
    try {
      const [detail, difference] = await Promise.all([
        api.versionGet(version.id),
        api.versionDiff(props.pageId, version.id),
      ]);
      setSelected(detail);
      setDiff(difference);
    } catch (caught) {
      setNote(toDomainError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  const saveVersion = async () => {
    setBusy(true);
    setNote(null);
    try {
      await api.versionCreate(props.pageId);
      await refetch();
      setNote("Version saved.");
    } catch (caught) {
      setNote(toDomainError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (version: VersionDetail) => {
    setBusy(true);
    setNote(null);
    try {
      await api.versionRestore(version.id);
      props.onRestored();
      await refetch();
      setSelected(null);
      setDiff(null);
      setNote("Restored. The previous state is saved as a version.");
    } catch (caught) {
      setNote(toDomainError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      class="flex w-72 shrink-0 flex-col border-l border-line bg-surface/60"
      aria-label="Version history"
    >
      <div class="flex items-center justify-between border-b border-line px-3 py-2">
        <span class="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
          History
        </span>
        <Button variant="ghost" onClick={props.onClose}>
          Close
        </Button>
      </div>

      <div class="border-b border-line px-3 py-2">
        <Button variant="solid" disabled={busy()} onClick={() => void saveVersion()}>
          Save version
        </Button>
      </div>

      <Show when={note()}>
        {(message) => (
          <p class="border-b border-line px-3 py-1.5 text-[10px] text-ink-muted">
            {message()}
          </p>
        )}
      </Show>

      <div class="min-h-0 flex-1 overflow-y-auto">
        <Show
          when={(versions() ?? []).length > 0}
          fallback={
            <p class="px-3 py-6 text-center text-xs text-ink-muted">No versions yet.</p>
          }
        >
          <For each={versions()}>
            {(version) => (
              <button
                class="block w-full border-b border-line/60 px-3 py-1.5 text-left hover:bg-line/40"
                classList={{ "bg-line/60": selected()?.id === version.id }}
                onClick={() => void inspect(version)}
              >
                <span class="flex items-baseline justify-between gap-2">
                  <span class="text-[11px]">{SOURCE_LABEL[version.source]}</span>
                  <span class="font-mono text-[10px] text-ink-muted">
                    {formatTime(version.createdAt)}
                  </span>
                </span>
                <span class="text-[10px] text-ink-muted">
                  {formatSize(version.sizeBytes)}
                </span>
              </button>
            )}
          </For>
        </Show>
      </div>

      <Show when={selected()}>
        {(version) => (
          <div class="max-h-[45%] overflow-y-auto border-t border-line p-3">
            <p class="mb-1 text-[10px] font-medium text-ink-muted">Preview</p>
            <pre class="max-h-40 overflow-auto whitespace-pre-wrap rounded border border-line bg-canvas p-2 font-mono text-[10px] leading-relaxed">
              {version().markdownCache.trim() || "(empty)"}
            </pre>

            <Show when={diff()}>
              {(summary) => (
                <p class="mt-2 text-[10px] text-ink-muted">
                  Compared with now: +{summary().added} blocks added, −{summary().removed}{" "}
                  removed.
                </p>
              )}
            </Show>

            <Button
              variant="solid"
              class="mt-2 w-full"
              disabled={busy()}
              onClick={() => void restore(version())}
            >
              Restore this version
            </Button>
            <p class="mt-1 text-[10px] text-ink-muted">
              The current text is saved as a version first, so restoring is undoable.
            </p>
          </div>
        )}
      </Show>
    </aside>
  );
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
