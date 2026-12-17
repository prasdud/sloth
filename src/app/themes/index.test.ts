import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  discoverThemes,
  getThemePalette,
  isThemeId,
  themePalettes,
  themes,
  themeSwatches,
} from "./index";

const THEME_TOKENS = [
  "canvas",
  "surface",
  "surface-subtle",
  "ink",
  "ink-muted",
  "line",
  "accent",
  "accent-contrast",
  "scrollbar",
  "scrollbar-hover",
  "scrollbar-active",
  "positive",
  "warning",
  "danger",
  "danger-contrast",
  "scrim",
] as const;

const appDir = join(process.cwd(), "src/app");
const themesDir = join(appDir, "themes");
const RAW_THEMES = Object.fromEntries(
  readdirSync(themesDir)
    .filter((name) => name.endsWith(".css"))
    .sort()
    .map((name) => [`./${name}`, readFileSync(join(themesDir, name), "utf8")]),
);
const appCss = readFileSync(join(appDir, "app.css"), "utf8");

const EXPECTED = {
  "eden-white": {
    scheme: "light",
    tokens: {
      canvas: "oklch(98% 0.004 100)",
      surface: "oklch(100% 0 0)",
      "surface-subtle": "oklch(96.5% 0.005 100)",
      ink: "oklch(25% 0.014 100)",
      "ink-muted": "oklch(46% 0.012 100)",
      line: "oklch(89.5% 0.006 100)",
      accent: "oklch(45% 0.105 145)",
      "accent-contrast": "oklch(99% 0 0)",
      scrollbar: "oklch(72% 0.055 145)",
      "scrollbar-hover": "oklch(58% 0.085 145)",
      "scrollbar-active": "oklch(45% 0.105 145)",
      positive: "oklch(45% 0.105 145)",
      warning: "oklch(52% 0.13 68)",
      danger: "oklch(50% 0.18 27)",
      "danger-contrast": "oklch(99% 0 0)",
      scrim: "oklch(0% 0 0 / 30%)",
    },
  },
  "eden-green": {
    scheme: "dark",
    tokens: {
      canvas: "oklch(18% 0.006 100)",
      surface: "oklch(22% 0.007 100)",
      "surface-subtle": "oklch(25.5% 0.008 100)",
      ink: "oklch(93% 0.005 100)",
      "ink-muted": "oklch(72% 0.008 100)",
      line: "oklch(34% 0.008 100)",
      accent: "oklch(74% 0.11 145)",
      "accent-contrast": "oklch(18% 0.015 145)",
      scrollbar: "oklch(44% 0.055 145)",
      "scrollbar-hover": "oklch(58% 0.085 145)",
      "scrollbar-active": "oklch(74% 0.11 145)",
      positive: "oklch(74% 0.11 145)",
      warning: "oklch(76% 0.13 75)",
      danger: "oklch(72% 0.16 27)",
      "danger-contrast": "oklch(20% 0.025 27)",
      scrim: "oklch(0% 0 0 / 30%)",
    },
  },
} as const;

function parseTheme(css: string) {
  const tokens: Record<string, string> = {};
  const counts: Record<string, number> = {};
  for (const match of css.matchAll(/--theme-([a-z-]+):\s*([^;]+);/g)) {
    const token = match[1]!;
    counts[token] = (counts[token] ?? 0) + 1;
    tokens[token] = match[2]!.trim();
  }
  const schemes = [...css.matchAll(/color-scheme:\s*([^;]+);/g)].map((match) =>
    match[1]!.trim(),
  );
  return { tokens, counts, schemes };
}

describe("theme discovery", () => {
  it("discovers bundled themes in deterministic label order", () => {
    expect(themes).toEqual([
      { id: "eden-green", label: "Eden Green" },
      { id: "eden-white", label: "Eden White" },
      { id: "vibecoded-purple", label: "Vibecoded Purple" },
    ]);
    expect(isThemeId("eden-white")).toBe(true);
    expect(isThemeId("eden-green")).toBe(true);
    expect(isThemeId("vibecoded-purple")).toBe(true);
    expect(isThemeId("system")).toBe(false);
  });

  it("extracts palettes and representative hue swatches from bundled theme files", () => {
    expect(themePalettes["eden-white"]?.scheme).toBe("light");
    expect(themePalettes["eden-white"]?.canvas).toBe("oklch(98% 0.004 100)");
    expect(themePalettes["eden-green"]?.scheme).toBe("dark");
    expect(themePalettes["eden-green"]?.accent).toBe("oklch(74% 0.11 145)");

    const swatches = themeSwatches(getThemePalette("eden-green"));
    expect(swatches.map((swatch) => swatch.label)).toEqual([
      "Canvas",
      "Surface",
      "Ink",
      "Accent",
      "Review",
      "Flag",
    ]);
    expect(swatches[3]?.color).toBe("oklch(74% 0.11 145)");
  });

  it("derives labels from filenames and rejects invalid or duplicate IDs", () => {
    expect(discoverThemes(["./zesty.css", "./warm-paper.css"])).toEqual([
      { id: "warm-paper", label: "Warm Paper" },
      { id: "zesty", label: "Zesty" },
    ]);
    expect(() => discoverThemes(["./Warm-Paper.css"])).toThrow();
    expect(() => discoverThemes(["./warm_paper.css"])).toThrow();
    expect(() => discoverThemes(["./warm--paper.css"])).toThrow();
    expect(() => discoverThemes(["./warm-paper.css", "./warm-paper.css"])).toThrow();
  });
});

describe("theme contract", () => {
  for (const [file, css] of Object.entries(RAW_THEMES)) {
    const id = file.replace(/^\.\//, "").replace(/\.css$/, "");

    it(`validates ${id}`, () => {
      expect(css).toMatch(new RegExp(`:root\\[data-theme="${id}"\\]\\s*\\{`));
      if (id === "eden-white")
        expect(css).toMatch(/:root,\s*:root\[data-theme="eden-white"\]/);

      const { tokens, counts, schemes } = parseTheme(css);
      expect(schemes).toHaveLength(1);
      expect(schemes[0]).toMatch(/^(light|dark)$/);
      for (const token of THEME_TOKENS) expect(counts[token]).toBe(1);
      expect(Object.keys(tokens).sort()).toEqual([...THEME_TOKENS].sort());
    });
  }

  it("preserves the exact Eden White and Eden Green palettes", () => {
    for (const [id, expected] of Object.entries(EXPECTED)) {
      const css = RAW_THEMES[`./${id}.css`];
      expect(css).toBeTruthy();
      const parsed = parseTheme(css!);
      expect(parsed.schemes).toEqual([expected.scheme]);
      expect(parsed.tokens).toEqual(expected.tokens);
    }
  });

  it("keeps palette literals and OS appearance preferences out of global CSS", () => {
    expect(appCss).not.toMatch(/prefers-color-scheme|oklch\(|rgba?\(|hsla?\(/);
    for (const token of THEME_TOKENS) {
      expect(appCss).toContain(`--color-${token}: var(--theme-${token});`);
    }
  });
});
