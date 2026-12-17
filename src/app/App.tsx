import { createEffect, createResource, createSignal, Show } from "solid-js";

import { api, type LibraryHealth } from "../lib/ipc";
import { Onboarding } from "./Onboarding";
import { applyWindowTheme } from "./theme";
import { Workspace } from "./Workspace";

function Opening() {
  return (
    <div class="flex h-full items-center justify-center">
      <p class="text-xs text-ink-muted">Opening Sloth Note…</p>
    </div>
  );
}

export default function App() {
  const [boot] = createResource(() => api.libraryState());
  const [health, setHealth] = createSignal<LibraryHealth | null>(null);

  // Theme is a per-library preference: apply it before the workspace mounts so
  // the selected palette never flashes. Onboarding uses the Eden White default.
  const [themeReady] = createResource(
    () => health(),
    async () => {
      try {
        applyWindowTheme(await api.settingsGet("ui.theme"));
      } catch {
        // Cosmetic only: never block the workspace on a theme preference.
        applyWindowTheme();
      }
      return true;
    },
  );

  createEffect(() => {
    const state = boot();
    if (state?.health) {
      setHealth(state.health);
    }
  });

  return (
    <Show when={!boot.loading} fallback={<Opening />}>
      <Show
        when={health()}
        fallback={
          <Show when={boot()}>
            {(state) => <Onboarding state={state()} onOpened={setHealth} />}
          </Show>
        }
      >
        {(loaded) => (
          <Show when={themeReady()} fallback={<Opening />}>
            <Workspace health={loaded()} />
          </Show>
        )}
      </Show>
    </Show>
  );
}
