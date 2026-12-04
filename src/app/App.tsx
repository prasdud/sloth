import { createResource, Show } from "solid-js";

import { toDomainError } from "../lib/errors";
import { api, type LibraryHealth } from "../lib/ipc";

/**
 * Phase 0 shell: the window, the sidebar frame, and a status card that proves
 * the typed IPC boundary and the SQLite layer are alive. Page navigation lands
 * in Phase 1 and the editor in Phase 2.
 */
export default function App() {
  const [boot] = createResource(async () => {
    const [info, health] = await Promise.all([api.appInfo(), api.libraryHealth()]);
    return { info, health };
  });

  return (
    <div class="flex h-full flex-col">
      <div class="titlebar-drag h-7 shrink-0" aria-hidden="true" />

      <div class="flex min-h-0 flex-1">
        <aside
          class="flex w-60 shrink-0 flex-col border-r border-line bg-surface/60"
          aria-label="Pages"
        >
          <div class="titlebar-drag flex h-10 items-center px-4">
            <span class="text-[13px] font-semibold tracking-tight">Sloth Note</span>
          </div>
          <div class="flex flex-1 flex-col items-center justify-center px-5 text-center">
            <p class="text-xs leading-relaxed text-ink-muted">
              No pages yet.
              <br />
              Pages land in Phase 1.
            </p>
          </div>
        </aside>

        <main class="flex min-w-0 flex-1 flex-col">
          <div class="titlebar-drag h-10 shrink-0" />
          <div class="mx-auto w-full max-w-2xl px-10 pb-16">
            <h1 class="text-2xl font-semibold tracking-tight">Foundation</h1>
            <p class="mt-2 text-sm text-ink-muted">
              Local-first notebook. No account, no telemetry, your words stay yours.
            </p>

            <Show
              when={!boot.error}
              fallback={
                <div class="mt-8 rounded-lg border border-line bg-surface p-4">
                  <p class="text-sm font-medium text-danger">Library unavailable</p>
                  <p class="mt-1 font-mono text-xs text-ink-muted">
                    {toDomainError(boot.error).message}
                  </p>
                </div>
              }
            >
              <Show when={boot()}>
                {(data) => (
                  <StatusCard health={data().health} version={data().info.version} />
                )}
              </Show>
            </Show>
          </div>
        </main>
      </div>
    </div>
  );
}

function StatusCard(props: { health: LibraryHealth; version: string }) {
  return (
    <section
      class="mt-8 rounded-lg border border-line bg-surface p-5"
      aria-label="Runtime status"
    >
      <div class="flex items-center gap-2">
        <span
          class="size-2 rounded-full"
          classList={{
            "bg-accent": props.health.ok,
            "bg-danger": !props.health.ok,
          }}
          aria-hidden="true"
        />
        <h2 class="text-[13px] font-semibold">
          {props.health.ok ? "Library ready" : "Library degraded"}
        </h2>
        <span class="ml-auto font-mono text-[11px] text-ink-muted">v{props.version}</span>
      </div>

      <dl class="mt-4 grid grid-cols-[7.5rem_1fr] gap-x-4 gap-y-2 text-xs">
        <Row label="Library" value={props.health.libraryPath} mono />
        <Row label="Database" value={props.health.databasePath} mono />
        <Row label="Schema" value={`v${props.health.schemaVersion}`} />
        <Row label="Journal" value={props.health.journalMode} />
        <Show when={props.health.message}>
          {(message) => <Row label="Detail" value={message()} />}
        </Show>
      </dl>
    </section>
  );
}

function Row(props: { label: string; value: string; mono?: boolean }) {
  return (
    <>
      <dt class="text-ink-muted">{props.label}</dt>
      <dd
        class="truncate text-ink"
        classList={{ "font-mono text-[11px]": props.mono }}
        title={props.value}
      >
        {props.value}
      </dd>
    </>
  );
}
