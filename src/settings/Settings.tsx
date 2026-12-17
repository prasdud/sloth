import { open } from "@tauri-apps/plugin-dialog";
import {
  createEffect,
  createResource,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";

import { applyWindowTheme } from "../app/theme";
import { toDomainError } from "../lib/errors";
import { ai, api, type BackupFile, type LibraryHealth, type Prompts } from "../lib/ipc";
import { Button } from "../ui/Button";
import { Dialog, DialogActions } from "../ui/Dialog";
import { Field } from "../ui/Field";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { Notice } from "../ui/Notice";
import { EmptyState } from "../ui/Panel";
import { PathText } from "../ui/PathText";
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

const CONTROL_BASE =
  "w-full rounded-lg border border-line bg-canvas px-2.5 text-ink outline-none transition-colors placeholder:text-ink-muted/70 focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60";
const MONO_INPUT_CLASS = `h-8 ${CONTROL_BASE} font-mono text-xs`;
const SELECT_CLASS = `h-8 ${CONTROL_BASE} pr-7 text-[13px]`;
const TEXTAREA_CLASS = `h-56 min-h-40 max-h-96 w-full resize-y rounded-lg border border-line bg-canvas p-2.5 font-mono text-xs leading-relaxed text-ink outline-none transition-colors focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`;
const DANGER_ACTION =
  "text-danger hover:border-danger/40 hover:bg-danger/10 hover:text-danger";

export function Settings(props: {
  health: LibraryHealth;
  version: string;
  onClose: () => void;
  onKeyChange?: () => void;
}) {
  const [tab, setTab] = createSignal<Tab>("general");
  const [vertical, setVertical] = createSignal(
    typeof window.matchMedia !== "function" ||
      window.matchMedia("(min-width: 768px)").matches,
  );
  const tabRefs = new Map<Tab, HTMLButtonElement>();

  onMount(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(min-width: 768px)");
    const update = () => setVertical(media.matches);
    update();
    media.addEventListener?.("change", update);
    onCleanup(() => media.removeEventListener?.("change", update));
  });

  const activeLabel = () => TABS.find((item) => item.id === tab())?.label ?? "";

  const focusTab = (index: number) => {
    const next = TABS[(index + TABS.length) % TABS.length];
    if (!next) return;
    setTab(next.id);
    tabRefs.get(next.id)?.focus();
  };

  const handleTabKey = (event: KeyboardEvent, index: number) => {
    if (event.key === "Home") {
      event.preventDefault();
      focusTab(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusTab(TABS.length - 1);
    } else if (vertical() && event.key === "ArrowDown") {
      event.preventDefault();
      focusTab(index + 1);
    } else if (vertical() && event.key === "ArrowUp") {
      event.preventDefault();
      focusTab(index - 1);
    } else if (!vertical() && event.key === "ArrowRight") {
      event.preventDefault();
      focusTab(index + 1);
    } else if (!vertical() && event.key === "ArrowLeft") {
      event.preventDefault();
      focusTab(index - 1);
    }
  };

  return (
    <Modal
      label="Settings"
      class="flex h-[min(36rem,calc(100vh-3rem))] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl md:flex-row"
      onClose={props.onClose}
    >
      <nav
        class="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-canvas/60 p-2 md:w-40 md:flex-col md:overflow-x-visible md:overflow-y-auto md:border-b-0 md:border-r"
        role="tablist"
        aria-label="Settings sections"
        aria-orientation={vertical() ? "vertical" : "horizontal"}
      >
        <For each={TABS}>
          {(item, index) => (
            <button
              ref={(element) => {
                tabRefs.set(item.id, element);
              }}
              class="shrink-0 rounded-md px-2.5 py-1.5 text-left text-xs whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:w-full"
              classList={{
                "bg-line/70 font-medium text-ink": tab() === item.id,
                "text-ink-muted hover:bg-line/40 hover:text-ink": tab() !== item.id,
              }}
              type="button"
              id={`settings-tab-${item.id}`}
              role="tab"
              aria-selected={tab() === item.id}
              aria-controls={`settings-panel-${item.id}`}
              tabIndex={tab() === item.id ? 0 : -1}
              onClick={() => setTab(item.id)}
              onKeyDown={(event) => handleTabKey(event, index())}
            >
              {item.label}
            </button>
          )}
        </For>
      </nav>

      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <header class="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
          <h2 class="text-xs font-semibold tracking-normal text-ink">Settings</h2>
          <Button
            variant="ghost"
            class="!size-7 !p-0"
            aria-label="Close settings"
            title="Close"
            onClick={props.onClose}
          >
            <Icon name="close" size={15} />
          </Button>
        </header>

        <div
          class="min-h-0 flex-1 overflow-y-auto px-5 py-4"
          role="tabpanel"
          id={`settings-panel-${tab()}`}
          aria-labelledby={`settings-tab-${tab()}`}
        >
          <h3 class="text-[15px] font-semibold tracking-tight text-ink">
            {activeLabel()}
          </h3>
          <div class="mt-4">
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
    </Modal>
  );
}

function GeneralTab(props: { health: LibraryHealth }) {
  const [theme, setTheme] = createSignal(
    document.documentElement.dataset["theme"] ?? "system",
  );

  const applyTheme = async (value: string) => {
    setTheme(value);
    applyWindowTheme(value);
    try {
      await api.settingsSet("ui.theme", value);
    } catch {
      // Theme is cosmetic; a failed write must not disrupt the session.
    }
  };

  return (
    <div class="space-y-5">
      <Field label="Library" hint="Notes and backups are stored in this folder.">
        <PathText value={props.health.libraryPath} class="w-full" />
      </Field>

      <Field label="Theme" hint="Applies immediately and is remembered per library.">
        <div
          class="inline-flex rounded-lg border border-line bg-canvas p-0.5"
          role="group"
          aria-label="Theme"
        >
          <For each={["system", "light", "dark"]}>
            {(option) => (
              <button
                class="h-7 rounded-md px-3 text-xs font-medium capitalize transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                classList={{
                  "bg-accent text-accent-contrast shadow-sm": theme() === option,
                  "text-ink-muted hover:bg-line/45 hover:text-ink": theme() !== option,
                }}
                type="button"
                aria-pressed={theme() === option}
                onClick={() => void applyTheme(option)}
              >
                {option}
              </button>
            )}
          </For>
        </div>
      </Field>

      <p class="border-t border-line pt-4 text-xs leading-relaxed text-ink-muted">
        No account, no telemetry. Network access is limited to the provider you configure.
      </p>
    </div>
  );
}

type ProviderBusy = "settings" | "key" | "delete" | "check" | null;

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
  const [busyAction, setBusyAction] = createSignal<ProviderBusy>(null);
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
    setBusyAction("settings");
    setError(null);
    setMessage(null);
    try {
      await ai.saveSettings(baseUrl(), model());
      setMessage("Saved.");
    } catch (caught) {
      setError(toDomainError(caught).message);
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  };

  const saveKey = async () => {
    setBusy(true);
    setBusyAction("key");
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
      setBusyAction(null);
    }
  };

  const deleteKey = async () => {
    setBusy(true);
    setBusyAction("delete");
    try {
      await ai.deleteKey();
      setMessage("Key removed.");
      await refetchKey();
      props.onKeyChange?.();
    } catch (caught) {
      setError(toDomainError(caught).message);
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  };

  const checkKey = async () => {
    setBusy(true);
    setBusyAction("check");
    setError(null);
    setMessage(null);
    try {
      await ai.checkKey();
      setMessage("The key works.");
    } catch (caught) {
      setError(toDomainError(caught).message);
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  };

  return (
    <div class="space-y-4" aria-busy={busy()}>
      <div class="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-canvas/60 px-3 py-2">
        <span class="flex items-center gap-2 text-xs">
          <span
            class="size-2 shrink-0 rounded-full"
            aria-hidden="true"
            classList={{
              "bg-accent": keyStatus()?.configured ?? false,
              "bg-ink-muted/40": !(keyStatus()?.configured ?? false),
            }}
          />
          <span class="font-medium text-ink">
            {keyStatus()?.configured ? "Key configured" : "No key configured"}
          </span>
        </span>
        <Show when={keyStatus()?.configured}>
          <div class="ml-auto flex flex-wrap items-center gap-1.5">
            <Button
              variant="secondary"
              class={DANGER_ACTION}
              disabled={busy()}
              aria-busy={busyAction() === "delete"}
              onClick={() => void deleteKey()}
            >
              {busyAction() === "delete" ? "Removing…" : "Remove"}
            </Button>
            <Button
              variant="secondary"
              disabled={busy()}
              aria-busy={busyAction() === "check"}
              onClick={() => void checkKey()}
            >
              {busyAction() === "check" ? "Checking…" : "Check key"}
            </Button>
          </div>
        </Show>
      </div>

      <Field
        label="API key"
        hint="Stored in the Keychain. Never written to the database or logs."
      >
        <div class="flex flex-wrap items-center gap-2">
          <input
            type="password"
            class={`min-w-[12rem] flex-1 ${MONO_INPUT_CLASS}`}
            placeholder="sk-…"
            value={key()}
            autocomplete="off"
            onInput={(event) => setKey(event.currentTarget.value)}
          />
          <Button
            variant="solid"
            disabled={busy() || key().trim().length < 8}
            aria-busy={busyAction() === "key"}
            onClick={() => void saveKey()}
          >
            {busyAction() === "key" ? "Saving…" : "Save key"}
          </Button>
        </div>
      </Field>

      <Show when={!providerKnown()}>
        <Notice variant="danger" class="rounded-lg border">
          Unknown AI provider “{settings()?.provider}”. AI actions are disabled. Select a
          valid provider; saving these settings resets it to DeepSeek.
        </Notice>
      </Show>

      <Field label="Provider" hint="DeepSeek is the only provider in this version.">
        <select
          class={SELECT_CLASS}
          disabled
          value={settings()?.provider ?? PROVIDERS[0]?.id ?? "deepseek"}
        >
          <For each={providerOptions()}>
            {(item) => <option value={item.id}>{item.label}</option>}
          </For>
        </select>
      </Field>

      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Base URL">
          <input
            class={MONO_INPUT_CLASS}
            value={baseUrl()}
            aria-invalid={urlError() !== null}
            onInput={(event) => setBaseUrl(event.currentTarget.value)}
          />
          <Show when={settings() !== undefined ? urlError() : null}>
            {(text) => (
              <span class="mt-1.5 block text-xs text-danger" role="alert">
                {text()}
              </span>
            )}
          </Show>
        </Field>
        <Field label="Model">
          <input
            class={MONO_INPUT_CLASS}
            value={model()}
            onInput={(event) => setModel(event.currentTarget.value)}
          />
        </Field>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <Button
          variant="solid"
          disabled={busy() || urlError() !== null}
          aria-busy={busyAction() === "settings"}
          onClick={() => void saveSettings()}
        >
          {busyAction() === "settings" ? "Saving…" : "Save provider settings"}
        </Button>
      </div>

      <Show when={message()}>
        {(text) => (
          <Notice variant="success" class="rounded-lg border">
            {text()}
          </Notice>
        )}
      </Show>
      <Show when={error()}>
        {(text) => (
          <Notice variant="danger" class="rounded-lg border">
            {text()}
          </Notice>
        )}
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
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <div
          class="inline-flex rounded-lg border border-line bg-canvas p-0.5"
          role="group"
          aria-label="Prompt type"
        >
          <For each={["review", "refactor"] as const}>
            {(option) => (
              <button
                class="h-7 rounded-md px-3 text-xs font-medium capitalize transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                classList={{
                  "bg-accent text-accent-contrast shadow-sm": kind() === option,
                  "text-ink-muted hover:bg-line/45 hover:text-ink": kind() !== option,
                }}
                type="button"
                aria-pressed={kind() === option}
                onClick={() => select(option)}
              >
                {option}
              </button>
            )}
          </For>
        </div>
        <Show when={current()}>
          {(prompt) => (
            <span class="ml-auto text-xs text-ink-muted">
              {prompt().isDefault ? "shipped default" : "customised"}
            </span>
          )}
        </Show>
      </div>

      <textarea
        class={TEXTAREA_CLASS}
        value={draft()}
        aria-label={`${kind()} prompt`}
        onInput={(event) => setDraft(event.currentTarget.value)}
      />

      <Show when={validation()}>
        {(text) => (
          <Notice variant="danger" class="rounded-lg border">
            {text()}
          </Notice>
        )}
      </Show>

      <div class="flex flex-wrap items-center gap-2">
        <Button
          variant="solid"
          disabled={prompts() === null || validation() !== null}
          onClick={() => void save()}
        >
          Save prompt
        </Button>
        <Button variant="secondary" class={DANGER_ACTION} onClick={() => void reset()}>
          Reset to default
        </Button>
        <Show when={message()}>
          {(text) => (
            <Notice variant="success" class="min-w-0 flex-1 basis-48 rounded-lg border">
              {text()}
            </Notice>
          )}
        </Show>
      </div>
    </div>
  );
}

type DataBusy = "backup" | "restore" | null;
type DataNotice = { variant: "success" | "danger"; text: string };

function DataTab(props: { health: LibraryHealth }) {
  const [notice, setNotice] = createSignal<DataNotice | null>(null);
  const [backups, { refetch }] = createResource<BackupFile[]>(() => api.backupList());
  const [busy, setBusy] = createSignal(false);
  const [busyAction, setBusyAction] = createSignal<DataBusy>(null);
  const [pendingRestore, setPendingRestore] = createSignal<BackupFile | null>(null);

  const backupNow = async () => {
    setBusy(true);
    setBusyAction("backup");
    setNotice(null);
    try {
      await api.backupNow();
      await refetch();
      setNotice({ variant: "success", text: "Backup written to backups/." });
    } catch (caught) {
      setNotice({
        variant: "danger",
        text: `Backup failed: ${toDomainError(caught).message}`,
      });
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  };

  const restore = async (backup: BackupFile) => {
    setPendingRestore(null);
    setBusy(true);
    setBusyAction("restore");
    setNotice(null);
    try {
      const result = await api.backupRestore(backup.path);
      setNotice({
        variant: "success",
        text: `Restored. Safety copy: ${result.safetyPath}`,
      });
      window.location.reload();
    } catch (caught) {
      setNotice({
        variant: "danger",
        text: `Restore failed: ${toDomainError(caught).message}`,
      });
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  };

  const exportLibrary = async () => {
    const destination = await open({ directory: true, multiple: false });
    if (!destination || Array.isArray(destination)) return;
    try {
      const summary = await api.libraryExport(destination);
      setNotice({
        variant: "success",
        text: `Exported ${summary.pages} pages to ${summary.destination}.`,
      });
    } catch (caught) {
      setNotice({
        variant: "danger",
        text: `Export failed: ${toDomainError(caught).message}`,
      });
    }
  };

  return (
    <div class="space-y-5" aria-busy={busy()}>
      <Field label="Database">
        <PathText value={props.health.databasePath} class="w-full" />
      </Field>
      <Field label="Schema">
        <p class="text-[13px] text-ink">
          v{props.health.schemaVersion} · {props.health.journalMode}
        </p>
      </Field>

      <div class="flex flex-wrap items-center gap-2">
        <Button variant="solid" onClick={() => void exportLibrary()}>
          Export library as Markdown…
        </Button>
        <Button
          variant="secondary"
          disabled={busy()}
          aria-busy={busyAction() === "backup"}
          onClick={() => void backupNow()}
        >
          {busyAction() === "backup" ? "Backing up…" : "Backup now"}
        </Button>
      </div>

      <Show when={notice()}>
        {(item) => (
          <Notice variant={item().variant} class="rounded-lg border">
            {item().text}
          </Notice>
        )}
      </Show>

      <div class="border-t border-line pt-4">
        <h4 class="text-xs font-semibold text-ink">Backups</h4>
        <p class="mt-1 text-xs leading-relaxed text-ink-muted">
          Daily database copies and Markdown exports; keeps 7 daily and 4 weekly. A
          running app backs up on launch.
        </p>

        <Show when={!backups.loading || backups() !== undefined}>
          <Show when={backups.error}>
            <Notice variant="danger" class="mt-3 rounded-lg border">
              Couldn’t load backups.
            </Notice>
          </Show>
          <Show when={backups()}>
            {(list) => (
              <Show
                when={list().length > 0}
                fallback={
                  <EmptyState
                    title="No backups yet"
                    description="Use Backup now, or let Sloth Note back up when the app launches."
                  />
                }
              >
                <ul class="mt-3 divide-y divide-line/70 overflow-hidden rounded-lg border border-line">
                  <For each={list()}>
                    {(backup) => (
                      <li class="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-xs">
                        <span class="w-16 shrink-0 font-medium text-ink-muted">
                          {backup.kind === "database" ? "Database" : "Export"}
                        </span>
                        <span
                          class="min-w-0 flex-1 truncate font-mono text-xs text-ink"
                          title={backup.date}
                        >
                          {backup.date}
                        </span>
                        <span class="shrink-0 text-ink-muted">
                          {Math.max(1, Math.round(backup.sizeBytes / 1024))} KB
                        </span>
                        <Show when={backup.kind === "database"}>
                          <Button
                            variant="secondary"
                            disabled={busy()}
                            aria-busy={busyAction() === "restore"}
                            aria-label={`Restore backup from ${backup.date}`}
                            onClick={() => setPendingRestore(backup)}
                          >
                            {busyAction() === "restore" ? "Restoring…" : "Restore"}
                          </Button>
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            )}
          </Show>
        </Show>
        <Show when={backups.loading && backups() === undefined && !backups.error}>
          <p class="mt-3 text-xs text-ink-muted">Loading backups…</p>
        </Show>
      </div>

      <p class="text-xs leading-relaxed text-ink-muted">
        Export is one-way. Restoring a backup never deletes the current database: a
        pre-restore copy is kept in backups/.
      </p>

      <Show when={pendingRestore()}>
        {(backup) => (
          <Dialog
            title="Restore this backup?"
            description={`Replace the current library with ${backup().name}? A safety copy of the current database is kept first.`}
            onClose={() => setPendingRestore(null)}
          >
            <DialogActions>
              <Button variant="ghost" onClick={() => setPendingRestore(null)}>
                Cancel
              </Button>
              <Button
                variant="solid"
                disabled={busy()}
                onClick={() => void restore(backup())}
              >
                Restore backup
              </Button>
            </DialogActions>
          </Dialog>
        )}
      </Show>
    </div>
  );
}

function AboutTab(props: { version: string }) {
  return (
    <div class="space-y-5">
      <div>
        <p class="text-sm font-semibold text-ink">Sloth Note v{props.version}</p>
        <p class="mt-2 max-w-prose text-[13px] leading-relaxed text-ink-muted">
          A local-first writing app for people who think by rambling. The AI points,
          flags, and reorganises your blocks; it never writes your prose.
        </p>
      </div>
      <ul class="space-y-2.5 rounded-lg border border-line bg-canvas/50 p-4 text-xs leading-relaxed text-ink-muted">
        <li class="flex gap-2">
          <Icon name="check" size={14} class="mt-0.5 text-accent" />
          <span>MIT licensed.</span>
        </li>
        <li class="flex gap-2">
          <Icon name="check" size={14} class="mt-0.5 text-accent" />
          <span>No accounts, no telemetry, no analytics.</span>
        </li>
        <li class="flex gap-2">
          <Icon name="check" size={14} class="mt-0.5 text-accent" />
          <span>Notes live in a local SQLite library; Markdown export at any time.</span>
        </li>
        <li class="flex gap-2">
          <Icon name="check" size={14} class="mt-0.5 text-accent" />
          <span>Your API key lives in the macOS Keychain.</span>
        </li>
      </ul>
    </div>
  );
}
