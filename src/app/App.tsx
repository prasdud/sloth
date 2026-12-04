import { createEffect, createResource, createSignal, Show } from "solid-js";

import { api, type LibraryHealth } from "../lib/ipc";
import { Onboarding } from "./Onboarding";
import { Workspace } from "./Workspace";

export default function App() {
  const [boot] = createResource(() => api.libraryState());
  const [health, setHealth] = createSignal<LibraryHealth | null>(null);

  createEffect(() => {
    const state = boot();
    if (state?.health) {
      setHealth(state.health);
    }
  });

  return (
    <Show
      when={!boot.loading}
      fallback={
        <div class="flex h-full items-center justify-center">
          <p class="text-xs text-ink-muted">Opening Sloth Note…</p>
        </div>
      }
    >
      <Show
        when={health()}
        fallback={
          <Show when={boot()}>
            {(state) => <Onboarding state={state()} onOpened={setHealth} />}
          </Show>
        }
      >
        {(loaded) => <Workspace health={loaded()} />}
      </Show>
    </Show>
  );
}
