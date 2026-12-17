export interface ThemeMeta {
  id: string;
  label: string;
}

const THEME_MODULES = import.meta.glob("./*.css", { eager: true });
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

export const themes: readonly ThemeMeta[] = discoverThemes(Object.keys(THEME_MODULES));
const themeIds = new Set(themes.map((theme) => theme.id));

export function isThemeId(id: string): boolean {
  return themeIds.has(id);
}
