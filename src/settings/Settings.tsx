import { open } from "@tauri-apps/plugin-dialog";
import {
  createEffect,
  createResource,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  type JSX,
} from "solid-js";

import { AI_RUN_BUSY, activeAiRun, beginAiRun, endAiRun } from "../ai/run";
import { toDomainError } from "../lib/errors";
import { isImeComposing } from "../lib/keyboard";
import {
  ai,
  api,
  type AiEvent,
  type BackupFile,
  type LibraryHealth,
  type Prompts,
} from "../lib/ipc";
import { Button } from "../ui/Button";
import { baseUrlError, promptError } from "./validation";

type Tab = "general" | "ai" | "prompts" | "data" | "about";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "general", label: "General" },
  { id: "ai", label: "AI Provider" },
  { id: "prompts", label: "Prompts" },
  { id: "data", label: "Data" },
  { id: "about", label: "About" },
];

const PROVIDERS: Array<{ id: string; label: string }> = [
  { id: "deepseek", label: "DeepSeek" },
];

export function Settings(props: {
  health: LibraryHealth;
  version: string;
  onClose: () => void;
  onKeyChange?: () => void;
}) {
  const [tab, setTab] = createSignal<Tab>("general");

  onMount(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if (event.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => window.removeEventListener("keydown", onKey));
  });

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-6"
      onClick={props.onClose}
      role="presentation"
    >
      <div
        class="flex h-[34rem] w-full max-w-2xl overflow-hidden rounded-xl border border-line bg-surface shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onClick={(event) => event.stopPropagation()}
      >
        <nav
          class="w-40 shrink-0 border-r border-line bg-canvas/60 p-2"
          role="tablist"
          aria-label="Settings sections"
        >
          <For each={TABS}>
            {(item) => (
              <button
                class="mb-0.5 block w-full rounded px-2 py-1 text-left text-xs"
                classList={{
                  "bg-line/70 text-ink": tab() === item.id,
                  "text-ink-muted hover:bg-line/40 hover:text-ink": tab() !== item.id,
                }}
                id={`settings-tab-${item.id}`}
                role="tab"
                aria-selected={tab() === item.id}
                aria-controls={`settings-panel-${item.id}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            )}
          </For>
        </nav>

        <div class="flex min-w-0 flex-1 flex-col">
          <div class="flex items-center justify-between border-b border-line px-4 py-2">
            <h2 class="text-sm font-semibold">Settings</h2>
            <Button variant="ghost" onClick={props.onClose}>
              Close
            </Button>
          </div>

          <div
            class="min-h-0 flex-1 overflow-y-auto p-4"
            role="tabpanel"
            id={`settings-panel-${tab()}`}
            aria-labelledby={`settings-tab-${tab()}`}
          >
            <Show when={tab() === "general"}>
              <GeneralTab health={props.health} />
            </Show>
            <Show when={tab() === "ai"}>
              <ProviderTab onKeyChange={props.onKeyChange} />
            </Show>
            <Show when={tab() === "prompts"}>
              <PromptsTab />
            </Show>
            <Show when={tab() === "data"}>
              <DataTab health={props.health} />
            </Show>
            <Show when={tab() === "about"}>
              <AboutTab version={props.version} />
            </Show>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field(props: { label: string; hint?: string; children: JSX.Element }) {
  return (
    <label class="mb-3 block">
      <span class="mb-1 block text-[11px] font-medium text-ink-muted">{props.label}</span>
      {props.children}
      <Show when={props.hint}>
        <span class="mt-1 block text-[10px] text-ink-muted">{props.hint}</span>
      </Show>
    </label>
  );
}

function GeneralTab(props: { health: LibraryHealth }) {
  const [theme, setTheme] = createSignal(
    document.documentElement.dataset["theme"] ?? "system",
  );

  const applyTheme = async (value: string) => {
    setTheme(value);
    document.documentElement.dataset["theme"] = value;
    try {
      await api.settingsSet("ui.theme", value);
    } catch {
      // Theme is cosmetic; a failed write must not disrupt the session.
    }
  };

  return (
    <div>
      <Field label="Library">
        <p class="break-all font-mono text-[11px]">{props.health.libraryPath}</p>
      </Field>
      <Field label="Theme" hint="Applies immediately and is remembered per library.">
        <div class="flex gap-1" role="group" aria-label="Theme">
          <For each={["system", "light", "dark"]}>
            {(option) => (
              <button
                class="rounded border px-2 py-1 text-[11px] capitalize"
                classList={{
                  "border-accent bg-accent/10": theme() === option,
                  "border-line hover:bg-line/40": theme() !== option,
                }}
                aria-pressed={theme() === option}
                onClick={() => void applyTheme(option)}
              >
                {option}
              </button>
            )}
          </For>
        </div>
      </Field>
      <p class="text-[11px] text-ink-muted">
        No account, no telemetry. Network access is limited to the provider you configure.
      </p>
    </div>
  );
}

function ProviderTab(props: { onKeyChange?: () => void }) {
  const [settings] = createResource(() => ai.settings());
  const [keyStatus, { refetch: refetchKey }] = createResource(() => ai.keyStatus());
  const [baseUrl, setBaseUrl] = createSignal("");
  const [model, setModel] = createSignal("");
  const [loadedDefaults, setLoadedDefaults] = createSignal(false);
  const [key, setKey] = createSignal("");
  const [message, setMessage] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);
  const urlError = () => baseUrlError(baseUrl());

  const providerKnown = () => {
    const current = settings();
    return !current || PROVIDERS.some((item) => item.id === current.provider);
  };

  const providerOptions = () => {
    const current = settings()?.provider;
    if (current && !PROVIDERS.some((item) => item.id === current)) {
      return [...PROVIDERS, { id: current, label: `Unknown (${current})` }];
    }
    return PROVIDERS;
  };

  createEffect(() => {
    const current = settings();
    if (current && !loadedDefaults()) {
      setBaseUrl(current.baseUrl);
      setModel(current.model);
      setLoadedDefaults(true);
    }
  });

  const saveSettings = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await ai.saveSettings(baseUrl(), model());
      setMessage("Saved.");
    } catch (caught) {
      setError(toDomainError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  const saveKey = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await ai.setKey(key());
      setKey("");
      setMessage("Key stored in the macOS Keychain.");
      await refetchKey();
      props.onKeyChange?.();
    } catch (caught) {
      setError(toDomainError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  const deleteKey = async () => {
    setBusy(true);
    try {
      await ai.deleteKey();
      setMessage("Key removed.");
      await refetchKey();
      props.onKeyChange?.();
    } catch (caught) {
      setError(toDomainError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  const checkKey = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await ai.checkKey();
      setMessage("The key works.");
    } catch (caught) {
      setError(toDomainError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div class="mb-4 flex items-center gap-2">
        <span
          class="size-2 rounded-full"
          aria-hidden="true"
          classList={{
            "bg-accent": keyStatus()?.configured ?? false,
            "bg-line": !(keyStatus()?.configured ?? false),
          }}
        />
        <span class="text-xs">
          {keyStatus()?.configured ? "Key configured" : "No key configured"}
        </span>
        <Show when={keyStatus()?.configured}>
          <Button variant="ghost" onClick={() => void deleteKey()} disabled={busy()}>
            Remove
          </Button>
          <Button variant="ghost" onClick={() => void checkKey()} disabled={busy()}>
            Check key
          </Button>
        </Show>
      </div>

      <Field
        label="API key"
        hint="Stored in the Keychain. Never written to the database or logs."
      >
        <div class="flex gap-1">
          <input
            type="password"
            class="min-w-0 flex-1 rounded border border-line bg-canvas px-2 py-1 font-mono text-xs outline-none focus:border-accent"
            placeholder="sk-…"
            value={key()}
            autocomplete="off"
            onInput={(event) => setKey(event.currentTarget.value)}
          />
          <Button
            variant="solid"
            disabled={busy() || key().trim().length < 8}
            onClick={() => void saveKey()}
          >
            Save key
          </Button>
        </div>
      </Field>

      <Show when={!providerKnown()}>
        <p class="mb-3 text-[11px] text-danger">
          Unknown AI provider “{settings()?.provider}”. AI actions are disabled. Select a
          valid provider; saving these settings resets it to DeepSeek.
        </p>
      </Show>

      <Field label="Provider" hint="DeepSeek is the only provider in this version.">
        <select
          class="w-full rounded border border-line bg-canvas px-2 py-1 text-[11px] outline-none disabled:opacity-60"
          disabled
          value={settings()?.provider ?? PROVIDERS[0]?.id ?? "deepseek"}
        >
          <For each={providerOptions()}>
            {(item) => <option value={item.id}>{item.label}</option>}
          </For>
        </select>
      </Field>

      <div class="mb-3 grid grid-cols-2 gap-2">
        <div>
          <span class="mb-1 block text-[11px] font-medium text-ink-muted">Base URL</span>
          <input
            class="w-full rounded border border-line bg-canvas px-2 py-1 font-mono text-[11px] outline-none focus:border-accent"
            value={baseUrl()}
            aria-label="Base URL"
            aria-invalid={urlError() !== null}
            onInput={(event) => setBaseUrl(event.currentTarget.value)}
          />
          <Show when={settings() !== undefined ? urlError() : null}>
            {(text) => (
              <span class="mt-1 block text-[10px] text-danger" role="alert">
                {text()}
              </span>
            )}
          </Show>
        </div>
        <div>
          <span class="mb-1 block text-[11px] font-medium text-ink-muted">Model</span>
          <input
            class="w-full rounded border border-line bg-canvas px-2 py-1 font-mono text-[11px] outline-none focus:border-accent"
            value={model()}
            aria-label="Model"
            onInput={(event) => setModel(event.currentTarget.value)}
          />
        </div>
      </div>

      <Button
        disabled={busy() || urlError() !== null}
        onClick={() => void saveSettings()}
      >
        Save provider settings
      </Button>

      <Show when={message()}>
        {(text) => (
          <p class="mt-3 text-[11px] text-accent" role="status">
            {text()}
          </p>
        )}
      </Show>
      <Show when={error()}>
        {(text) => (
          <p class="mt-3 text-[11px] text-danger" role="alert">
            {text()}
          </p>
        )}
      </Show>

      <Show when={keyStatus()?.configured}>
        <DebugStream />
      </Show>
    </div>
  );
}

function DebugStream() {
  const [lines, setLines] = createSignal<string[]>([]);
  const [status, setStatus] = createSignal<"idle" | "streaming" | "done" | "failed">(
    "idle",
  );

  const start = async () => {
    setLines([]);
    if (!beginAiRun("test")) {
      setStatus("failed");
      setLines([`✕ ${AI_RUN_BUSY}`]);
      return;
    }
    setStatus("streaming");

    const handle = (event: AiEvent) => {
      if (event.type === "line") setLines((current) => [...current, event.line]);
      if (event.type === "finished") setStatus("done");
      if (event.type === "cancelled") setStatus("done");
      if (event.type === "failed") {
        setStatus("failed");
        setLines((current) => [...current, `✕ ${event.code}: ${event.message}`]);
      }
    };

    try {
      await ai.stream(
        {
          system:
            'You are a connectivity test for an editor. Reply with exactly one JSONL object: {"type":"pong"}.',
          payload: '{"type":"ping"}',
        },
        handle,
      );
    } catch (caught) {
      setStatus("failed");
      setLines((current) => [...current, `✕ ${toDomainError(caught).message}`]);
    } finally {
      endAiRun();
    }
  };

  return (
    <div class="mt-5 border-t border-line pt-3">
      <p class="text-[11px] font-medium text-ink-muted">Developer: stream test</p>
      <p class="mb-2 mt-0.5 text-[10px] text-ink-muted">
        Temporary pane for verifying streaming and cancellation. It disappears once Review
        and Refactor use the same channel.
      </p>
      <div class="flex gap-1">
        <Button
          disabled={status() === "streaming" || activeAiRun() !== null}
          title={
            activeAiRun() !== null && activeAiRun() !== "test" ? AI_RUN_BUSY : undefined
          }
          onClick={() => void start()}
        >
          Send test
        </Button>
        <Button disabled={status() !== "streaming"} onClick={() => void ai.cancel()}>
          Cancel
        </Button>
        <span class="self-center text-[10px] text-ink-muted">{status()}</span>
      </div>
      <Show when={lines().length > 0}>
        <pre class="mt-2 max-h-32 overflow-auto rounded border border-line bg-canvas p-2 font-mono text-[10px] leading-relaxed">
          {lines().join("\n")}
        </pre>
      </Show>
    </div>
  );
}

function PromptsTab() {
  const [prompts, setPrompts] = createSignal<Prompts | null>(null);
  const [kind, setKind] = createSignal<"review" | "refactor">("review");
  const [draft, setDraft] = createSignal("");
  const [message, setMessage] = createSignal<string | null>(null);

  const load = async () => {
    const loaded = await ai.prompts();
    setPrompts(loaded);
    setDraft(loaded.review.text);
  };

  void load();

  const select = (next: "review" | "refactor") => {
    setKind(next);
    const current = prompts();
    if (current)
      setDraft(next === "review" ? current.review.text : current.refactor.text);
    setMessage(null);
  };

  const save = async () => {
    const updated = await ai.setPrompt(kind(), draft());
    setPrompts(updated);
    const saved = kind() === "review" ? updated.review : updated.refactor;
    setMessage(saved.isDefault ? "Saved as the default." : "Custom prompt saved.");
  };

  const reset = async () => {
    const updated = await ai.resetPrompt(kind());
    setPrompts(updated);
    const next = kind() === "review" ? updated.review : updated.refactor;
    setDraft(next.text);
    setMessage("Reset to the shipped default.");
  };

  const current = () => {
    const loaded = prompts();
    if (!loaded) return null;
    return kind() === "review" ? loaded.review : loaded.refactor;
  };

  const validation = () => (prompts() ? promptError(draft()) : null);

  return (
    <div>
      <div class="mb-2 flex items-center gap-1">
        <For each={["review", "refactor"] as const}>
          {(option) => (
            <button
              class="rounded border px-2 py-1 text-[11px] capitalize"
              classList={{
                "border-accent bg-accent/10": kind() === option,
                "border-line hover:bg-line/40": kind() !== option,
              }}
              aria-pressed={kind() === option}
              onClick={() => select(option)}
            >
              {option}
            </button>
          )}
        </For>
        <Show when={current()}>
          {(prompt) => (
            <span class="ml-auto text-[10px] text-ink-muted">
              {prompt().isDefault ? "shipped default" : "customised"}
            </span>
          )}
        </Show>
      </div>

      <textarea
        class="h-56 w-full resize-none rounded border border-line bg-canvas p-2 font-mono text-[11px] leading-relaxed outline-none focus:border-accent"
        value={draft()}
        aria-label={`${kind()} prompt`}
        onInput={(event) => setDraft(event.currentTarget.value)}
      />

      <Show when={validation()}>
        {(text) => (
          <p class="mt-2 text-[11px] text-danger" role="alert">
            {text()}
          </p>
        )}
      </Show>

      <div class="mt-2 flex items-center gap-2">
        <Button
          variant="solid"
          disabled={prompts() === null || validation() !== null}
          onClick={() => void save()}
        >
          Save prompt
        </Button>
        <Button onClick={() => void reset()}>Reset to default</Button>
        <Show when={message()}>
          {(text) => <span class="text-[10px] text-ink-muted">{text()}</span>}
        </Show>
      </div>
    </div>
  );
}

function DataTab(props: { health: LibraryHealth }) {
  const [message, setMessage] = createSignal<string | null>(null);
  const [backups, { refetch }] = createResource<BackupFile[]>(() => api.backupList());
  const [busy, setBusy] = createSignal(false);

  const backupNow = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await api.backupNow();
      await refetch();
      setMessage("Backup written to backups/.");
    } catch (caught) {
      setMessage(`Backup failed: ${toDomainError(caught).message}`);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (backup: BackupFile) => {
    const confirmed = window.confirm(
      `Replace the current library with ${backup.name}? A safety copy of the current database is kept first.`,
    );
    if (!confirmed) return;

    setBusy(true);
    setMessage(null);
    try {
      const result = await api.backupRestore(backup.path);
      setMessage(`Restored. Safety copy: ${result.safetyPath}`);
      window.location.reload();
    } catch (caught) {
      setMessage(`Restore failed: ${toDomainError(caught).message}`);
    } finally {
      setBusy(false);
    }
  };

  const exportLibrary = async () => {
    const destination = await open({ directory: true, multiple: false });
    if (!destination || Array.isArray(destination)) return;
    try {
      const summary = await api.libraryExport(destination);
      setMessage(`Exported ${summary.pages} pages to ${summary.destination}.`);
    } catch (caught) {
      setMessage(`Export failed: ${toDomainError(caught).message}`);
    }
  };

  return (
    <div>
      <Field label="Database">
        <p class="break-all font-mono text-[11px]">{props.health.databasePath}</p>
      </Field>
      <Field label="Schema">
        <p class="text-[11px]">
          v{props.health.schemaVersion} · {props.health.journalMode}
        </p>
      </Field>
      <div class="flex gap-2">
        <Button variant="solid" onClick={() => void exportLibrary()}>
          Export library as Markdown…
        </Button>
        <Button disabled={busy()} onClick={() => void backupNow()}>
          Backup now
        </Button>
      </div>

      <Show when={message()}>
        {(text) => <p class="mt-3 text-[11px] text-ink-muted">{text()}</p>}
      </Show>

      <div class="mt-4 border-t border-line pt-3">
        <p class="text-[11px] font-medium text-ink-muted">Backups</p>
        <p class="mt-0.5 text-[10px] text-ink-muted">
          Daily database copies and Markdown archives. Seven daily and four weekly are
          kept; a running app backs up in the background on launch.
        </p>

        <Show
          when={(backups() ?? []).length > 0}
          fallback={<p class="mt-2 text-[10px] text-ink-muted">No backups yet.</p>}
        >
          <div class="mt-2 max-h-40 overflow-y-auto">
            <For each={backups()}>
              {(backup) => (
                <div class="flex items-center gap-2 border-b border-line/50 py-1 text-[11px]">
                  <span class="w-14 shrink-0 text-ink-muted">
                    {backup.kind === "database" ? "Database" : "Export"}
                  </span>
                  <span class="min-w-0 flex-1 truncate font-mono text-[10px]">
                    {backup.date}
                  </span>
                  <span class="shrink-0 text-[10px] text-ink-muted">
                    {Math.max(1, Math.round(backup.sizeBytes / 1024))} KB
                  </span>
                  <Show when={backup.kind === "database"}>
                    <button
                      class="shrink-0 rounded px-1 text-[10px] text-accent hover:underline"
                      disabled={busy()}
                      onClick={() => void restore(backup)}
                      aria-label={`Restore backup from ${backup.date}`}
                    >
                      Restore
                    </button>
                  </Show>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>

      <p class="mt-3 text-[10px] text-ink-muted">
        Export is one-way. Restoring a backup never deletes the current database: a
        pre-restore copy is kept in backups/.
      </p>
    </div>
  );
}

function AboutTab(props: { version: string }) {
  return (
    <div class="text-xs leading-relaxed text-ink-muted">
      <p class="text-sm font-semibold text-ink">Sloth Note v{props.version}</p>
      <p class="mt-2">
        A local-first writing app for people who think by rambling. The AI points, flags,
        and reorganises your blocks; it never writes your prose.
      </p>
      <ul class="mt-3 space-y-1">
        <li>MIT licensed.</li>
        <li>No accounts, no telemetry, no analytics.</li>
        <li>Notes live in a local SQLite library; Markdown export at any time.</li>
        <li>Your API key lives in the macOS Keychain.</li>
      </ul>
    </div>
  );
}
