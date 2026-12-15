import { Editor } from "@tiptap/core";
import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";

import { buildRefactorPayload, applyPlan, validatePlan } from "../src/ai/refactor";
import { buildAiUnits } from "../src/ai/segments";
import { buildReviewPayload, parseJsonlLines, validateReview } from "../src/ai/review";
import {
  buildExtensions,
  markdownToDocJson,
  serializeMarkdown,
} from "../src/editor/schema";

/**
 * Pure-logic benchmarks for the save and AI paths at realistic page sizes.
 * Run with: pnpm exec vitest run --config vitest.perf.config.ts scripts/app-perf.test.ts
 * jsdom has no layout or paint, so treat these as lower bounds.
 */
function documentMarkdown(words: number): string {
  const paragraph = Array.from({ length: 100 }, (_, index) => `word${index}`).join(" ");
  const paragraphs = Math.ceil(words / 100);
  return Array.from({ length: paragraphs }, (_, index) =>
    index % 10 === 0 ? `## Section ${index / 10}\n\n${paragraph}` : paragraph,
  ).join("\n\n");
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

function measure(run: () => void, trials = 5): { medianMs: number; maxMs: number } {
  const samples: number[] = [];
  for (let i = 0; i < trials; i += 1) {
    const started = performance.now();
    run();
    samples.push(performance.now() - started);
  }
  return {
    medianMs: Number(median(samples).toFixed(2)),
    maxMs: Number(Math.max(...samples).toFixed(2)),
  };
}

it("records save and AI pipeline timings", () => {
  const results: Record<string, unknown> = {};

  for (const words of [2_000, 5_000, 15_000, 25_000]) {
    const markdown = documentMarkdown(words);
    const docJson = measure(() => void markdownToDocJson(markdown), 5);
    const parsed = markdownToDocJson(markdown);
    const editor = new Editor({
      extensions: buildExtensions(),
      content: JSON.parse(parsed),
    });
    const serialized = measure(() => void serializeMarkdown(editor), 5);
    editor.destroy();
    const openPage = measure(() => {
      const opened = new Editor({
        extensions: buildExtensions(),
        content: JSON.parse(parsed),
      });
      opened.destroy();
    }, 3);

    const review = buildReviewPayload("Draft", parsed);
    const refactor = buildRefactorPayload("Draft", parsed);

    const reviewLines = review.payload.blocks.slice(0, 60).map((block) =>
      JSON.stringify({
        type: "comment",
        blockId: block.blockId,
        role: "weak_claim",
        reason: "Needs a sharper claim.",
        quote: "",
      }),
    );
    const reviewJsonl = `${reviewLines.join("\n")}\n`;
    const reviewValidation = measure(() => {
      const objects: unknown[] = [];
      const parsedLines = parseJsonlLines(reviewJsonl);
      objects.push(...parsedLines.objects);
      validateReview(objects, review.payload.blocks, review.words);
    });

    const outlineFor = (entries: typeof refactor.units) => ({
      type: "outline",
      items: entries.map((entry) =>
        entry.type === "paragraph" && !entry.atomic
          ? { kind: "paragraph", unitIds: [entry.unitId] }
          : { kind: "block", unitId: entry.unitId },
      ),
    });
    const cuts = { type: "cuts", unitIds: [] as string[] };
    const units = refactor.units;
    const outline = outlineFor(units);
    const deriveUnits = measure(() => void buildAiUnits(parsed));
    const deriveValidate = measure(() => {
      const derived = buildAiUnits(parsed);
      validatePlan([outlineFor(derived), cuts], derived);
    });
    const validation = measure(() => void validatePlan([outline, cuts], units));
    const plan = validatePlan([outline, cuts], units).plan!;
    const applied = measure(() => void applyPlan(parsed, plan));
    const planApplied = applyPlan(parsed, plan).docJson;

    results[`${words}w`] = {
      blocks: new Set(units.map((entry) => entry.blockId)).size,
      units: units.length,
      payloadBytes: JSON.stringify(refactor.payload).length,
      markdownParse: docJson,
      openPageEditorMount: openPage,
      markdownSerialize: serialized,
      validateReview60: reviewValidation,
      deriveUnits,
      deriveValidate,
      validatePlan: validation,
      applyPlan: applied,
      appliedDocBytes: planApplied.length,
    };
  }

  writeFileSync("/tmp/sloth-app-perf.json", JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
  expect(Object.keys(results)).toHaveLength(4);
});
