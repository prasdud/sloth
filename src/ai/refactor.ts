import { uuidv7 } from "../editor/uuid";
import { collectReviewBlocks, countWords, type ReviewBlock } from "./review";

export const REFACTOR_ROLES = [
  "core_thesis",
  "go_deeper",
  "tangent",
  "unverified",
] as const;
export type RefactorRole = (typeof REFACTOR_ROLES)[number];

const MAX_WORDS = 15_000;
const MAX_LABELS = 30;
const MAX_LABEL_WORDS = 6;
const MAX_LABEL_CHARS = 60;
const MAX_FLAGS = 40;

export type OutlineItem =
  { kind: "block"; blockId: string } | { kind: "label"; text: string; level: 2 | 3 };

export interface RefactorFlag {
  blockId: string;
  role: RefactorRole;
  reason: string;
}

export interface RefactorPlan {
  outline: OutlineItem[];
  cuts: string[];
  flags: RefactorFlag[];
}

interface PmNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: PmNode[];
  text?: string;
  marks?: unknown[];
}

export interface PlanValidation {
  plan: RefactorPlan | null;
  errors: string[];
}

export function buildRefactorPayload(pageTitle: string, docJson: string) {
  const blocks = collectReviewBlocks(docJson);
  const words = countWords(blocks);

  return {
    payload: {
      mode: "refactor" as const,
      pageTitle,
      roles: [...REFACTOR_ROLES],
      blocks,
    },
    blocks,
    words,
    tooLong: words > MAX_WORDS,
  };
}

/**
 * Applies the refactor contract. Any violation invalidates the whole plan: a
 * structural edit must be provably complete before the user sees it.
 */
export function validatePlan(objects: unknown[], blocks: ReviewBlock[]): PlanValidation {
  const known = new Set(blocks.map((block) => block.blockId));
  const errors: string[] = [];

  let outline: OutlineItem[] | null = null;
  let cuts: string[] | null = null;
  const flags: RefactorFlag[] = [];

  for (const value of objects) {
    if (typeof value !== "object" || value === null) {
      errors.push("a line was not an object");
      continue;
    }

    const candidate = value as Record<string, unknown>;
    switch (candidate["type"]) {
      case "outline": {
        if (outline) errors.push("more than one outline line");
        const items = candidate["items"];
        if (!Array.isArray(items)) {
          errors.push("the outline has no items array");
          break;
        }
        const parsed: OutlineItem[] = [];
        for (const item of items) {
          const entry = item as Record<string, unknown>;
          if (entry["kind"] === "block") {
            const blockId = entry["blockId"];
            if (typeof blockId !== "string" || !known.has(blockId)) {
              errors.push("the outline references an unknown block");
              continue;
            }
            parsed.push({ kind: "block", blockId });
          } else if (entry["kind"] === "label") {
            const text = typeof entry["text"] === "string" ? entry["text"].trim() : "";
            const level = entry["level"];
            if (
              text === "" ||
              text.length > MAX_LABEL_CHARS ||
              text.split(/\s+/).length > MAX_LABEL_WORDS ||
              text.includes("\n")
            ) {
              errors.push("a label is empty, too long, or over 6 words");
              continue;
            }
            if (level !== 2 && level !== 3) {
              errors.push("a label level is not 2 or 3");
              continue;
            }
            parsed.push({ kind: "label", text, level });
          } else {
            errors.push("the outline has an unknown item kind");
          }
        }
        outline = parsed;
        break;
      }
      case "cuts": {
        if (cuts) errors.push("more than one cuts line");
        const ids = candidate["blockIds"];
        if (!Array.isArray(ids)) {
          errors.push("the cuts line has no blockIds array");
          break;
        }
        const parsed: string[] = [];
        for (const id of ids) {
          if (typeof id !== "string" || !known.has(id)) {
            errors.push("the cuts line references an unknown block");
            continue;
          }
          parsed.push(id);
        }
        cuts = parsed;
        break;
      }
      case "flag": {
        const blockId = candidate["blockId"];
        const role = candidate["role"];
        const reason =
          typeof candidate["reason"] === "string" ? candidate["reason"].trim() : "";
        if (typeof blockId !== "string" || !known.has(blockId)) {
          errors.push("a flag references an unknown block");
        } else if (
          typeof role !== "string" ||
          !REFACTOR_ROLES.includes(role as RefactorRole)
        ) {
          errors.push("a flag has an unknown role");
        } else if (reason === "" || reason.length > 160 || reason.includes("\n")) {
          errors.push("a flag reason is not one line of 1-160 characters");
        } else {
          flags.push({ blockId, role: role as RefactorRole, reason });
        }
        break;
      }
      default:
        errors.push("unknown line type");
    }
  }

  if (!outline) errors.push("no outline line");
  if (!cuts) errors.push("no cuts line");
  if (flags.length > MAX_FLAGS) errors.push("too many flags");

  if (!outline || !cuts) {
    return { plan: null, errors };
  }

  const labels = outline.filter((item) => item.kind === "label");
  const kept = outline
    .filter((item) => item.kind === "block")
    .map((item) => item.blockId);

  if (labels.length > MAX_LABELS) errors.push("too many labels");

  // Coverage invariant: every block exactly once across outline + cuts.
  const seen = new Map<string, number>();
  for (const id of [...kept, ...cuts]) {
    seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  for (const block of blocks) {
    const count = seen.get(block.blockId) ?? 0;
    if (count === 0) errors.push(`block ${block.blockId} is missing from the plan`);
    if (count > 1) errors.push(`block ${block.blockId} appears more than once`);
  }
  for (const [id, count] of seen) {
    if (!known.has(id) && count > 0) errors.push(`unknown block ${id} in the plan`);
  }
  if (kept.length === 0) errors.push("the plan keeps no blocks");

  if (errors.length > 0) {
    return { plan: null, errors };
  }

  return {
    plan: {
      outline,
      cuts,
      flags,
    },
    errors,
  };
}

/**
 * True when validation failed because the plan is incomplete (missing outline
 * or cuts lines, or blocks missing from coverage), which is how a truncated
 * model response usually shows up.
 */
export function isIncompletePlan(errors: string[]): boolean {
  return errors.some(
    (error) =>
      error === "no outline line" ||
      error === "no cuts line" ||
      (error.startsWith("block ") && error.endsWith(" is missing from the plan")),
  );
}

export interface AppliedPlan {
  docJson: string;
  cutBlocks: string[];
}

/**
 * Builds the new document: outline order, labels as provisional headings, cuts
 * removed. Every kept block is copied, never rebuilt, and its text is compared
 * byte-for-byte with the source before anything is applied.
 */
export function applyPlan(sourceDocJson: string, plan: RefactorPlan): AppliedPlan {
  const source = JSON.parse(sourceDocJson) as PmNode;
  const byId = new Map<string, PmNode>();

  const index = (node: PmNode) => {
    const blockId = node.attrs?.["blockId"];
    if (typeof blockId === "string") byId.set(blockId, node);
    for (const child of node.content ?? []) index(child);
  };
  index(source);

  const content: PmNode[] = [];
  const cutBlocks: string[] = [];

  for (const item of plan.outline) {
    if (item.kind === "label") {
      content.push({
        type: "heading",
        attrs: {
          blockId: uuidv7(),
          level: item.level,
          source: "ai",
          provisional: true,
        },
        content: [{ type: "text", text: item.text }],
      });
      continue;
    }

    const node = byId.get(item.blockId);
    if (!node) throw new Error(`block ${item.blockId} vanished from the document`);
    content.push(structuredClone(node));
  }

  for (const id of plan.cuts) {
    const node = byId.get(id);
    if (node) cutBlocks.push(JSON.stringify(node));
  }

  return {
    docJson: JSON.stringify({ type: "doc", content }),
    cutBlocks,
  };
}

/** Compares the text of every kept block with its source. */
export function verifyVerbatim(
  sourceDocJson: string,
  appliedDocJson: string,
): { ok: boolean; mismatched: string[] } {
  const source = blocksById(sourceDocJson);
  const applied = blocksById(appliedDocJson);
  const mismatched: string[] = [];

  for (const [blockId, text] of applied) {
    if (source.has(blockId) && source.get(blockId) !== text) {
      mismatched.push(blockId);
    }
  }

  return { ok: mismatched.length === 0, mismatched };
}

function blocksById(docJson: string): Map<string, string> {
  const result = new Map<string, string>();
  let doc: PmNode;
  try {
    doc = JSON.parse(docJson) as PmNode;
  } catch {
    return result;
  }

  const visit = (node: PmNode) => {
    const blockId = node.attrs?.["blockId"];
    if (typeof blockId === "string" && isTextBlock(node.type)) {
      result.set(blockId, textOf(node));
    }
    for (const child of node.content ?? []) visit(child);
  };
  visit(doc);

  return result;
}

function isTextBlock(type: string | undefined): boolean {
  return type === "paragraph" || type === "heading" || type === "codeBlock";
}

function textOf(node: PmNode): string {
  if (typeof node.text === "string") return node.text;
  return (node.content ?? [])
    .map((child) => (child.type === "hardBreak" ? "\n" : textOf(child)))
    .join("");
}
