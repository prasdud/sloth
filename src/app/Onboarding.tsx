import { open } from "@tauri-apps/plugin-dialog";
import { createSignal, For, Show } from "solid-js";

import { toDomainError } from "../lib/errors";
import { api, type LibraryHealth, type LibraryState } from "../lib/ipc";
import { Button } from "../ui/Button";
import { Dialog, DialogActions } from "../ui/Dialog";

export function Onboarding(props: {
  state: LibraryState;
  onOpened: (health: LibraryHealth) => void;
}) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [confirmPath, setConfirmPath] = createSignal<string | null>(null);

  const openLibrary = async (path: string, create: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const health = await api.libraryOpen(path, create);
      props.onOpened(health);
    } catch (caught) {
      setError(toDomainError(caught).message);
    } finally {
      setBusy(false);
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
      if (inspection.hasDatabase || inspection.isEmpty) {
        await openLibrary(inspection.path, true);
        return;
      }
      // A folder with files but no database: never initialise silently.
      setConfirmPath(inspection.path);
    } catch (caught) {
      setError(toDomainError(caught).message);
    }
  };

  return (
    <div class="flex h-full flex-col">
      <div class="titlebar-drag h-10 shrink-0" aria-hidden="true" />

      <div class="flex flex-1 items-center justify-center px-8 pb-16">
        <div class="w-full max-w-md">
          <h1 class="text-xl font-semibold tracking-tight">Sloth Note</h1>
          <p class="mt-2 text-sm leading-relaxed text-ink-muted">
            A local-first notebook for people who think by rambling. Your words stay
            yours: the editor never rewrites them, and the AI only points, flags, and
            reorganises.
          </p>

          <ul class="mt-4 space-y-1 text-xs text-ink-muted">
            <li>No account. No subscription. No telemetry.</li>
            <li>Notes live in a folder on this Mac. Markdown export at any time.</li>
            <li>Bring your own API key later, when you want a review.</li>
          </ul>

          <div class="mt-8 rounded-lg border border-line bg-surface p-4">
            <p class="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
              Your library
            </p>
            <p class="mt-1 break-all font-mono text-xs">
              {props.state.defaultDir ?? "Choose a folder to get started"}
            </p>

            <div class="mt-4 flex flex-wrap gap-2">
              <Show when={props.state.defaultDir}>
                {(dir) => (
                  <Button
                    variant="solid"
                    disabled={busy()}
                    onClick={() => void openLibrary(dir(), true)}
                  >
                    Use this folder
                  </Button>
                )}
              </Show>
              <Button disabled={busy()} onClick={() => void chooseFolder()}>
                Choose another folder…
              </Button>
            </div>

            <Show when={error()}>
              {(message) => (
                <p class="mt-3 rounded border border-danger/40 bg-danger/8 px-2 py-1 text-[11px] text-danger">
                  {message()}
                </p>
              )}
            </Show>
          </div>

          <Show when={props.state.recent.length > 0}>
            <div class="mt-6">
              <p class="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
                Recent libraries
              </p>
              <div class="mt-2 space-y-1">
                <For each={props.state.recent}>
                  {(path) => (
                    <button
                      class="block w-full truncate rounded px-2 py-1 text-left font-mono text-[11px] text-ink-muted hover:bg-line/50 hover:text-ink"
                      title={path}
                      disabled={busy()}
                      onClick={() => void openLibrary(path, false)}
                    >
                      {path}
                    </button>
                  )}
                </For>
              </div>
            </div>
          </Show>

          <Show when={props.state.error}>
            {(message) => (
              <p class="mt-4 text-[11px] text-ink-muted">
                Last library could not be opened: {message()}
              </p>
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
                  if (target) void openLibrary(target, true);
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
