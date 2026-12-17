import { For, Show, createSignal } from "solid-js";

import { applyWindowTheme, resolveTheme } from "../app/theme";
import { getThemePalette, themes, themeSwatches } from "../app/themes";
import { api } from "../lib/ipc";
import { Icon } from "../ui/Icon";

/** Interactive named-theme selector with a live animated workspace & hue preview. */
export function ThemesTab() {
  const [theme, setTheme] = createSignal(
    resolveTheme(document.documentElement.dataset["theme"]),
  );
  const [previewId, setPreviewId] = createSignal<string | null>(null);
  const optionRefs = new Map<string, HTMLButtonElement>();

  const activePreviewId = () => previewId() ?? theme();
  const previewMeta = () =>
    themes.find((item) => item.id === activePreviewId()) ?? themes[0];
  const palette = () => getThemePalette(activePreviewId());
  const swatches = () => themeSwatches(palette());

  const applyTheme = async (value: string) => {
    setTheme(value);
    applyWindowTheme(value);
    try {
      await api.settingsSet("ui.theme", value);
    } catch {
      // Theme is cosmetic; a failed write must not disrupt the session.
    }
  };

  const moveSelection = (currentIndex: number, nextIndex: number) => {
    if (themes.length === 0) return;
    const wrapped = ((nextIndex % themes.length) + themes.length) % themes.length;
    const target = themes[wrapped];
    if (!target) return;
    optionRefs.get(target.id)?.focus();
    if (wrapped !== currentIndex || target.id !== theme()) {
      void applyTheme(target.id);
    }
  };

  const handleKeyDown = (event: KeyboardEvent, index: number) => {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      moveSelection(index, index + 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      moveSelection(index, index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      moveSelection(index, 0);
    } else if (event.key === "End") {
      event.preventDefault();
      moveSelection(index, themes.length - 1);
    }
  };

  return (
    <div class="space-y-4">
      <p class="text-xs text-ink-muted">
        Applies immediately and is remembered per library. Hover or select a theme to
        inspect its palette.
      </p>

      <div
        class="theme-stage-surface overflow-hidden rounded-xl border"
        data-theme-preview={activePreviewId()}
        style={{
          "background-color": palette().canvas,
          "border-color": palette().line,
          color: palette().ink,
        }}
      >
        <div
          class="theme-stage-surface flex items-center justify-between border-b px-3.5 py-2"
          style={{
            "background-color": palette().surface,
            "border-color": palette().line,
          }}
        >
          <div class="flex items-baseline gap-2">
            <span class="text-xs font-medium">{previewMeta()?.label ?? ""}</span>
            <span
              class="theme-stage-surface text-[11px]"
              style={{ color: palette().inkMuted }}
            >
              {palette().scheme === "dark" ? "Dark" : "Light"}
            </span>
          </div>
          <span
            class="theme-stage-surface text-[11px] font-medium"
            style={{
              color:
                activePreviewId() === theme() ? palette().accent : palette().inkMuted,
            }}
          >
            {activePreviewId() === theme() ? "Active" : "Preview"}
          </span>
        </div>

        <div
          class="grid min-h-[8rem] grid-cols-[6.75rem_minmax(0,1fr)]"
          aria-hidden="true"
        >
          <div
            class="theme-stage-surface flex flex-col gap-0.5 border-r p-2 text-[10px]"
            style={{
              "background-color": palette().surface,
              "border-color": palette().line,
            }}
          >
            <div class="relative overflow-hidden rounded px-1.5 py-1 font-medium">
              <span
                class="theme-stage-surface absolute inset-0 opacity-14"
                style={{ "background-color": palette().accent }}
              />
              <span
                class="theme-stage-surface relative block truncate"
                style={{ color: palette().ink }}
              >
                Field notes
              </span>
            </div>
            <div
              class="theme-stage-surface truncate px-1.5 py-1 pl-3"
              style={{ color: palette().inkMuted }}
            >
              Rough draft
            </div>
            <div
              class="theme-stage-surface truncate px-1.5 py-1"
              style={{ color: palette().inkMuted }}
            >
              Reading log
            </div>
          </div>

          <div
            class="theme-stage-surface relative flex flex-col justify-center px-5 py-3 pr-6"
            style={{ "background-color": palette().canvas }}
          >
            <p
              class="theme-stage-surface mb-1.5 text-center text-[13px] font-semibold leading-tight tracking-tight"
              style={{ color: palette().ink }}
            >
              Field notes
            </p>
            <p
              class="theme-stage-surface text-[11px] leading-[1.55]"
              style={{ color: palette().ink }}
            >
              Lorem ipsum dolor sit amet,{" "}
              <span
                class="theme-stage-surface rounded-xs px-0.5"
                style={{
                  "text-decoration": "underline",
                  "text-decoration-color": palette().warning,
                  "text-decoration-thickness": "1.5px",
                  "text-underline-offset": "2px",
                }}
              >
                consectetur adipiscing elit
              </span>
              , sed do eiusmod tempor incididunt.
            </p>
            <p
              class="theme-stage-surface mt-1 text-[10.5px] leading-[1.45]"
              style={{ color: palette().inkMuted }}
            >
              Ut enim ad minim veniam, quis nostrud exercitation.
            </p>
            <span
              class="theme-stage-surface absolute right-1.5 top-3 h-8 w-[3px] rounded-full"
              style={{ "background-color": palette().scrollbar }}
            />
          </div>
        </div>

        <div
          class="theme-stage-surface grid grid-cols-6 gap-2 border-t px-3.5 py-2.5"
          style={{
            "background-color": palette().surfaceSubtle,
            "border-color": palette().line,
          }}
        >
          <For each={swatches()}>
            {(swatch, index) => (
              <div class="theme-swatch-item flex flex-col items-center gap-1">
                <span
                  class="theme-swatch-chip h-3.5 w-full rounded border"
                  data-swatch={swatch.id}
                  style={{
                    "background-color": swatch.color,
                    "border-color": palette().line,
                    "--swatch-delay": `${index() * 28}ms`,
                  }}
                />
                <span
                  class="theme-stage-surface text-[11px] leading-none"
                  style={{ color: palette().inkMuted }}
                >
                  {swatch.label}
                </span>
              </div>
            )}
          </For>
        </div>
      </div>

      <div
        class="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
        role="radiogroup"
        aria-label="Theme"
      >
        <For each={themes}>
          {(option, index) => {
            const optionPalette = () => getThemePalette(option.id);
            const selected = () => theme() === option.id;
            return (
              <button
                ref={(element) => {
                  optionRefs.set(option.id, element);
                }}
                type="button"
                role="radio"
                aria-checked={selected()}
                tabIndex={selected() ? 0 : -1}
                data-theme-option={option.id}
                class="theme-card flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                classList={{
                  "border-accent bg-accent/8 ring-1 ring-accent": selected(),
                  "border-line bg-surface hover:bg-surface-subtle": !selected(),
                }}
                onMouseEnter={() => setPreviewId(option.id)}
                onMouseLeave={() => setPreviewId(null)}
                onClick={() => {
                  if (option.id !== theme()) void applyTheme(option.id);
                }}
                onKeyDown={(event) => handleKeyDown(event, index())}
              >
                <div class="min-w-0">
                  <div class="truncate text-[13px] font-medium text-ink">
                    {option.label}
                  </div>
                  <div class="text-[11px] text-ink-muted">
                    {optionPalette().scheme === "dark" ? "Dark" : "Light"}
                  </div>
                </div>

                <div class="flex shrink-0 items-center gap-2">
                  <span class="flex items-center" aria-hidden="true">
                    <For each={themeSwatches(optionPalette()).slice(0, 5)}>
                      {(swatch, swatchIndex) => (
                        <span
                          class="theme-hue-dot size-3.5 rounded-full border"
                          classList={{ "-ml-1.5": swatchIndex() > 0 }}
                          style={{
                            "background-color": swatch.color,
                            "border-color": optionPalette().line,
                          }}
                        />
                      )}
                    </For>
                  </span>
                  <span class="flex size-4 items-center justify-center text-accent">
                    <Show when={selected()}>
                      <Icon name="check" size={14} />
                    </Show>
                  </span>
                </div>
              </button>
            );
          }}
        </For>
      </div>
    </div>
  );
}
