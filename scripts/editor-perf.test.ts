import { Editor } from "@tiptap/core";
import { expect, it } from "vitest";

import { writeFileSync } from "node:fs";

import { buildExtensions, markdownToDocJson } from "../src/editor/schema";

/**
 * Keystroke cost at 25k words. This runs in jsdom, so it measures ProseMirror
 * transaction + schema cost without a real compositor; treat it as a lower
 * bound and confirm in the release app (docs/perf.md).
 */
const TARGET_WORDS = 25_000;
const TRIALS = 120;

function buildLargeDocument(): string {
  const paragraph = Array.from({ length: 100 }, (_, index) => `word${index}`).join(" ");
  const paragraphs = Math.ceil(TARGET_WORDS / 100);
  return Array.from({ length: paragraphs }, (_, index) =>
    index % 10 === 0 ? `## Section ${index / 10}\n\n${paragraph}` : paragraph,
  ).join("\n\n");
}

function percentile(values: number[], fraction: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.floor(fraction * sorted.length));
  return sorted[index] ?? 0;
}

it("records keystroke latency at 25k words", () => {
  const markdown = buildLargeDocument();
  const words = markdown.split(/\s+/).length;
  expect(words).toBeGreaterThanOrEqual(TARGET_WORDS);

  const editor = new Editor({
    extensions: buildExtensions(),
    content: markdownToDocJson(markdown),
  });

  const durations: number[] = [];
  let position = 10;

  for (let trial = 0; trial < TRIALS; trial += 1) {
    position = Math.max(1, (position * 7919 + 13) % (editor.state.doc.content.size - 2));
    const started = performance.now();
    editor.view.dispatch(editor.state.tr.insertText("x", position));
    durations.push(performance.now() - started);
    editor.view.dispatch(editor.state.tr.delete(position, position + 1));
  }

  const result = {
    words,
    trials: TRIALS,
    p50: Number(percentile(durations, 0.5).toFixed(2)),
    p95: Number(percentile(durations, 0.95).toFixed(2)),
    max: Number(Math.max(...durations).toFixed(2)),
  };

  editor.destroy();
  writeFileSync("/tmp/sloth-editor-perf.json", JSON.stringify(result, null, 2));
  console.log(`editor-keystroke-p95-ms ${JSON.stringify(result)}`);
  expect(result.p95).toBeGreaterThan(0);
});
