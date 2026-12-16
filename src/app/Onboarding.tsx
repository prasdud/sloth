import { open } from "@tauri-apps/plugin-dialog";
import { createSignal, For, Show } from "solid-js";

import { toDomainError } from "../lib/errors";
import { api, type LibraryHealth, type LibraryState } from "../lib/ipc";
import { Button } from "../ui/Button";
import { Dialog, DialogActions } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Notice } from "../ui/Notice";
import { PathText } from "../ui/PathText";

type Pending = { key: string; label: "Opening…" | "Creating…" };

export function Onboarding(props: {
  state: LibraryState;
  onOpened: (health: LibraryHealth) => void;
}) {
  const [pending, setPending] = createSignal<Pending | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [confirmPath, setConfirmPath] = createSignal<string | null>(null);
  const busy = () => pending() !== null;

  const pendingLabel = (key: string, idle: string) =>
    pending()?.key === key ? pending()!.label : idle;

  const openLibrary = async (
    key: string,
    path: string,
    create: boolean,
    label: Pending["label"],
  ) => {
    setPending({ key, label });
    setError(null);
    try {
      const health = await api.libraryOpen(path, create);
      props.onOpened(health);
    } catch (caught) {
      setError(toDomainError(caught).message);
    } finally {
      setPending(null);
    }
  };

  const chooseFolder = async () => {
    const selection = await open({
      directory: true,
      multiple: false,
      title: "Choose a library folder",
    });
    if (!selection || Array.isArray(selection)) return;

    try {
      const inspection = await api.libraryInspect(selection);
      if (inspection.hasDatabase) {
        await openLibrary("choose", inspection.path, true, "Opening…");
        return;
      }
      if (inspection.isEmpty) {
        await openLibrary("choose", inspection.path, true, "Creating…");
        return;
      }
      // A folder with files but no database: never initialise silently.
      setConfirmPath(inspection.path);
    } catch (caught) {
      setError(toDomainError(caught).message);
    }
  };

  return (
    <div class="flex h-full min-h-0 flex-col">
      <div class="titlebar-drag h-10 shrink-0" aria-hidden="true" />

      <div class="min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto flex min-h-full w-full max-w-lg flex-col justify-center px-6 py-5">
          <header class="flex items-center gap-3">
            <div
              class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-contrast shadow-sm"
              aria-hidden="true"
            >
              <Icon name="file" size={19} />
            </div>
            <div class="min-w-0">
              <p class="text-[13px] font-semibold tracking-tight">Sloth Note</p>
              <p class="text-xs text-ink-muted">
                Local-first writing, without the ghostwriting.
              </p>
            </div>
          </header>

          <h1 class="mt-5 text-xl font-semibold tracking-tight">
            A quiet place to think out loud.
          </h1>
          <p class="mt-1.5 text-sm leading-relaxed text-ink-muted">
            Ramble freely, then let the AI flag weak claims and reorganise blocks. Every
            sentence stays yours.
          </p>

          <ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
            <li class="flex items-center gap-1.5">
              <Icon name="check" size={13} class="text-positive" />
              No account or telemetry
            </li>
            <li class="flex items-center gap-1.5">
              <Icon name="check" size={13} class="text-positive" />
              Markdown export anytime
            </li>
            <li class="flex items-center gap-1.5">
              <Icon name="check" size={13} class="text-positive" />
              Bring your own AI key later
            </li>
          </ul>

          <section
            class="mt-5 rounded-xl border border-line bg-surface p-4 shadow-sm"
            aria-label="Your library"
          >
            <div class="flex items-start gap-3">
              <div class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-ink-muted">
                <Icon name="folder" size={16} />
              </div>
              <div class="min-w-0 flex-1">
                <h2 class="text-[13px] font-semibold">Your library</h2>
                <p class="mt-0.5 text-xs leading-relaxed text-ink-muted">
                  Pages live in one folder on this Mac. You can choose a different folder
                  anytime.
                </p>
              </div>
            </div>

            <div class="mt-3 rounded-lg border border-line/70 bg-canvas/60 px-2.5 py-1.5">
              <Show
                when={props.state.defaultDir}
                fallback={
                  <p class="py-1 text-xs text-ink-muted">
                    Choose a folder to get started.
                  </p>
                }
              >
                {(dir) => <PathText value={dir()} />}
              </Show>
            </div>

            <div class="mt-3 flex flex-wrap items-center gap-2">
              <Show when={props.state.defaultDir}>
                {(dir) => (
                  <Button
                    variant="solid"
                    size="md"
                    disabled={busy()}
                    onClick={() => void openLibrary("default", dir(), true, "Opening…")}
                  >
                    {pendingLabel("default", "Use this folder")}
                  </Button>
                )}
              </Show>
              <Button
                variant="secondary"
                size="md"
                disabled={busy()}
                onClick={() => void chooseFolder()}
              >
                {pendingLabel("choose", "Choose another folder…")}
              </Button>
            </div>

            <Show when={pending()?.key === "confirm" ? pending() : null}>
              {(current) => (
                <p
                  class="mt-3 flex items-center gap-1.5 text-xs text-ink-muted"
                  role="status"
                  aria-live="polite"
                >
                  <Icon name="folder" size={14} />
                  {current().label}
                </p>
              )}
            </Show>

            <Show when={error()}>
              {(message) => (
                <Notice variant="danger" class="mt-3 rounded-lg border">
                  {message()}
                </Notice>
              )}
            </Show>
          </section>

          <Show when={props.state.recent.length > 0}>
            <section class="mt-5" aria-label="Recent libraries">
              <h2 class="text-xs font-semibold text-ink-muted">Recent libraries</h2>
              <ul class="mt-1.5 overflow-hidden rounded-xl border border-line bg-surface">
                <For each={props.state.recent}>
                  {(path, index) => (
                    <li classList={{ "border-t border-line/70": index() > 0 }}>
                      <button
                        type="button"
                        class="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-line/35 disabled:opacity-50"
                        title={path}
                        disabled={busy()}
                        onClick={() =>
                          void openLibrary(`recent:${path}`, path, false, "Opening…")
                        }
                      >
                        <Icon name="folder" size={15} class="text-ink-muted" />
                        <PathText value={path} copy={false} class="min-w-0 flex-1" />
                        <Show
                          when={pending()?.key === `recent:${path}`}
                          fallback={
                            <Icon name="chevron-right" size={14} class="text-ink-muted" />
                          }
                        >
                          <span class="shrink-0 text-xs text-ink-muted">Opening…</span>
                        </Show>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </section>
          </Show>

          <Show when={props.state.error}>
            {(message) => (
              <Notice variant="danger" class="mt-4 rounded-lg border">
                Last library could not be opened: {message()}
              </Notice>
            )}
          </Show>
        </div>
      </div>

      <Show when={confirmPath()}>
        {(path) => (
          <Dialog
            title="Use this folder anyway?"
            description={`${path()} already contains files but no Sloth Note library. Starting here will add sloth-note.db to it. Nothing that is already there will be moved or deleted.`}
            onClose={() => setConfirmPath(null)}
          >
            <DialogActions>
              <Button onClick={() => setConfirmPath(null)}>Cancel</Button>
              <Button
                variant="solid"
                onClick={() => {
                  const target = confirmPath();
                  setConfirmPath(null);
                  if (target) {
                    void openLibrary("confirm", target, true, "Creating…");
                  }
                }}
              >
                Create library here
              </Button>
            </DialogActions>
          </Dialog>
        )}
      </Show>
    </div>
  );
}
