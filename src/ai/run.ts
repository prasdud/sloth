import { createSignal } from "solid-js";

export type AiRunKind = "review" | "refactor" | "test";

export const AI_RUN_BUSY =
  "Another AI request is already running. Wait for it to finish.";

const [active, setActive] = createSignal<AiRunKind | null>(null);

/** The AI stream currently in flight, if any. At most one may run at a time. */
export const activeAiRun = active;

export function beginAiRun(kind: AiRunKind): boolean {
  if (active() !== null) return false;
  setActive(kind);
  return true;
}

export function endAiRun(): void {
  setActive(null);
}
