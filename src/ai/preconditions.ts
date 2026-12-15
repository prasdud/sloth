import { AI_RUN_BUSY, type AiRunKind } from "./run";

const MAX_WORDS = 15_000;

export interface PreconditionInput {
  /** `null` while the key status is still loading. */
  keyConfigured: boolean | null;
  /** Derived AI units (sentence segments plus atomic blocks). */
  unitCount: number;
  wordCount: number;
  activeAiRun: AiRunKind | null;
}

export interface PreconditionReasons {
  /** `null` when the action is enabled; otherwise why it is disabled. */
  review: string | null;
  refactor: string | null;
}

function commonReason(input: PreconditionInput, label: "Review" | "Refactor") {
  if (input.keyConfigured === null) return "Checking API key…";
  if (!input.keyConfigured) {
    return `Add a DeepSeek API key in Settings → AI Provider to use ${label}.`;
  }
  if (input.activeAiRun !== null) return AI_RUN_BUSY;
  if (input.unitCount === 0 || input.wordCount === 0) {
    return `This page is empty. Add some text before running ${label}.`;
  }
  if (input.wordCount > MAX_WORDS) {
    return `This page is ${input.wordCount.toLocaleString()} words — over the 15,000-word ${label} cap. Split this page first.`;
  }
  return null;
}

/** Pure precondition checks for the Review and Refactor triggers. */
export function preconditionReasons(input: PreconditionInput): PreconditionReasons {
  const review = commonReason(input, "Review");
  const common = commonReason(input, "Refactor");
  const refactor =
    common ??
    (input.unitCount < 2
      ? "Refactor needs at least two sentences or blocks. Add more text first."
      : null);
  return { review, refactor };
}
