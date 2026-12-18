import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  createEffect,
  createResource,
  createSignal,
  onCleanup,
  onMount,
  Show,
} from "solid-js";

import appIconUrl from "../../assets/icon-source.png";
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
  const [focused, setFocused] = createSignal(true);

  onMount(() => {
    const syncDomFocus = () => setFocused(!document.hidden && document.hasFocus());
    const onBlur = () => setFocused(false);
    const onFocus = () => setFocused(true);

    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", syncDomFocus);

    let unlisten: (() => void) | undefined;
    let disposed = false;
    try {
      const current = getCurrentWindow();
      void current
        .isFocused()
        .then((active) => {
          if (!disposed) setFocused(active);
        })
        .catch(() => {
          // Running outside Tauri or window capability unavailable.
        });
      void current
        .onFocusChanged(({ payload }) => {
          if (!disposed) setFocused(payload);
        })
        .then((stop) => {
          if (disposed) {
            stop();
          } else {
            unlisten = stop;
          }
        })
        .catch(() => {
          // Older runtime or missing capability: DOM blur/focus still drives state.
        });
    } catch {
      // Running outside Tauri (e.g. unit tests or browser preview).
    }

    onCleanup(() => {
      disposed = true;
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", syncDomFocus);
      unlisten?.();
    });
  });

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
    <div class="relative h-full overflow-hidden">
      <div
        class="h-full transition-[filter] duration-200 ease-out"
        classList={{ "blur-md": !focused() }}
        data-window-blurred={!focused() ? "true" : "false"}
      >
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
      </div>

      <div
        class="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-canvas/55 transition-opacity duration-200 ease-out"
        classList={{ "opacity-100": !focused(), "opacity-0": focused() }}
        data-window-blur-mask
        data-visible={!focused() ? "true" : "false"}
        aria-hidden={focused() ? "true" : undefined}
      >
        <img
          src={appIconUrl}
          alt="Sloth Note"
          class="size-72 select-none rounded-[64px] shadow-md transition-transform duration-200 ease-out"
          classList={{ "scale-100": !focused(), "scale-95": focused() }}
          draggable={false}
        />
      </div>
    </div>
  );
}
