export interface ThemeMeta {
  id: string;
  label: string;
}

export type ThemeScheme = "light" | "dark";

export interface ThemePalette {
  scheme: ThemeScheme;
  canvas: string;
  surface: string;
  surfaceSubtle: string;
  ink: string;
  inkMuted: string;
  line: string;
  accent: string;
  accentContrast: string;
  scrollbar: string;
  positive: string;
  warning: string;
  danger: string;
}

export interface ThemeSwatch {
  id: keyof Omit<ThemePalette, "scheme">;
  label: string;
  color: string;
}

const THEME_MODULES = import.meta.glob("./*.css", { eager: true });
const THEME_RAW = import.meta.glob("./*.css", {
  eager: true,
  query: "?raw",
  import: "default",
}) as Record<string, string>;
const THEME_FILENAME = /^\.\/([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\.css$/;

/** Discovers bundled CSS themes and derives stable IDs and labels from filenames. */
export function discoverThemes(files: readonly string[]): ThemeMeta[] {
  const seen = new Set<string>();
  const discovered = files.map((file) => {
    const id = THEME_FILENAME.exec(file)?.[1];
    if (file !== `./${id}.css` || !id) {
      throw new Error(`Invalid theme filename: ${file}`);
    }
    if (seen.has(id)) {
      throw new Error(`Duplicate theme ID: ${id}`);
    }
    seen.add(id);
    const label = id
      .split("-")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
    return { id, label };
  });
  return discovered.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
}

/** Parses color-scheme and palette variables from a bundled theme stylesheet. */
export function parseThemePalette(css: string): ThemePalette {
  const raw: Record<string, string> = {};
  for (const match of css.matchAll(/--theme-([a-z-]+):\s*([^;]+);/g)) {
    const token = match[1];
    const value = match[2];
    if (token && value) raw[token] = value.trim();
  }
  const schemeMatch = /color-scheme:\s*(light|dark)\s*;/.exec(css);
  const scheme: ThemeScheme = schemeMatch?.[1] === "dark" ? "dark" : "light";

  return {
    scheme,
    canvas: raw["canvas"] ?? "",
    surface: raw["surface"] ?? "",
    surfaceSubtle: raw["surface-subtle"] ?? "",
    ink: raw["ink"] ?? "",
    inkMuted: raw["ink-muted"] ?? "",
    line: raw["line"] ?? "",
    accent: raw["accent"] ?? "",
    accentContrast: raw["accent-contrast"] ?? "",
    scrollbar: raw["scrollbar"] ?? "",
    positive: raw["positive"] ?? "",
    warning: raw["warning"] ?? "",
    danger: raw["danger"] ?? "",
  };
}

export const themes: readonly ThemeMeta[] = discoverThemes(Object.keys(THEME_MODULES));
const themeIds = new Set(themes.map((theme) => theme.id));

export const themePalettes: Readonly<Record<string, ThemePalette>> = Object.fromEntries(
  themes.map((theme) => {
    const source = THEME_RAW[`./${theme.id}.css`] ?? "";
    return [theme.id, parseThemePalette(source)];
  }),
);

export function getThemePalette(id: string): ThemePalette {
  return (
    themePalettes[id] ??
    themePalettes["eden-white"] ??
    Object.values(themePalettes)[0] ??
    parseThemePalette("")
  );
}

/** Six representative hues for rendering animated theme previews and swatches. */
export function themeSwatches(palette: ThemePalette): ThemeSwatch[] {
  return [
    { id: "canvas", label: "Canvas", color: palette.canvas },
    { id: "surface", label: "Surface", color: palette.surface },
    { id: "ink", label: "Ink", color: palette.ink },
    { id: "accent", label: "Accent", color: palette.accent },
    { id: "warning", label: "Review", color: palette.warning },
    { id: "danger", label: "Flag", color: palette.danger },
  ];
}

export function isThemeId(id: string): boolean {
  return themeIds.has(id);
}
