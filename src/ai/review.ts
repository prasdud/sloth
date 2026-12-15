import { anchorQuote } from "../lib/anchors";
import type { Annotation } from "../lib/ipc";

export const REVIEW_ROLES = [
  "inaccurate",
  "off_topic",
  "needs_source",
  "weak_claim",
] as const;
export type ReviewRole = (typeof REVIEW_ROLES)[number];

const MAX_WORDS = 15_000;
const MAX_COMMENTS = 60;
const COMMENTS_PER_1000_WORDS = 12;

export interface ReviewBlock {
  blockId: string;
  type: string;
  text: string;
}

export interface ReviewPayload {
  mode: "review";
  pageTitle: string;
  roles: string[];
  blocks: ReviewBlock[];
}

export interface ReviewComment {
  blockId: string;
  role: ReviewRole;
  reason: string;
  quote: string;
  prefix: string;
  suffix: string;
  unanchored: boolean;
}

export interface ReviewValidation {
  comments: ReviewComment[];
  rejected: Array<{ line: string; reason: string }>;
  overCap: boolean;
}

interface PmNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: PmNode[];
  text?: string;
}

/**
 * The review unit is a text-bearing leaf block (paragraph, heading, code
 * block). Container blocks and inline text nodes are not sent: the model should
 * point at the smallest thing that can carry a sentence.
 */
export function collectReviewBlocks(docJson: string): ReviewBlock[] {
  let doc: PmNode;
  try {
    doc = JSON.parse(docJson) as PmNode;
  } catch {
    return [];
  }

  const blocks: ReviewBlock[] = [];

  const visit = (node: PmNode) => {
    const blockId = node.attrs?.["blockId"];
    const isLeafText =
      node.type === "paragraph" || node.type === "heading" || node.type === "codeBlock";

    if (isLeafText && typeof blockId === "string") {
      blocks.push({ blockId, type: node.type ?? "paragraph", text: textOf(node) });
    }

    for (const child of node.content ?? []) visit(child);
  };

  visit(doc);
  return blocks;
}

function textOf(node: PmNode): string {
  if (typeof node.text === "string") return node.text;
  return (node.content ?? [])
    .map((child) => (child.type === "hardBreak" ? "\n" : textOf(child)))
    .join("");
}

export function countWords(blocks: ReviewBlock[]): number {
  return blocks.reduce(
    (total, block) => total + block.text.split(/\s+/).filter(Boolean).length,
    0,
  );
}

export function buildReviewPayload(
  pageTitle: string,
  docJson: string,
): {
  payload: ReviewPayload;
  words: number;
  tooLong: boolean;
} {
  const blocks = collectReviewBlocks(docJson);
  const words = countWords(blocks);

  return {
    payload: {
      mode: "review",
      pageTitle,
      roles: [...REVIEW_ROLES],
      blocks,
    },
    words,
    tooLong: words > MAX_WORDS,
  };
}

/**
 * Parses complete JSONL lines out of a streaming buffer. Returns the objects it
 * could read plus the lines that were not valid JSON, and the unparsed tail.
 */
export function parseJsonlLines(buffer: string): {
  objects: unknown[];
  rejected: Array<{ line: string; reason: string }>;
  rest: string;
} {
  const objects: unknown[] = [];
  const rejected: Array<{ line: string; reason: string }> = [];
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";

  for (const raw of lines) {
    const line = raw.trim();
    if (line === "") continue;

    try {
      objects.push(JSON.parse(line));
    } catch {
      rejected.push({ line, reason: "not valid JSON" });
    }
  }

  return { objects, rejected, rest };
}

/** Applies the review contract to parsed lines. Invalid lines never block valid ones. */
export function validateReview(
  objects: unknown[],
  blocks: ReviewBlock[],
  words: number,
): ReviewValidation {
  const byId = new Map(blocks.map((block) => [block.blockId, block]));
  const comments: ReviewComment[] = [];
  const rejected: Array<{ line: string; reason: string }> = [];
  const cap = Math.min(
    MAX_COMMENTS,
    Math.max(1, Math.ceil((words / 1000) * COMMENTS_PER_1000_WORDS)),
  );

  for (const value of objects) {
    if (typeof value !== "object" || value === null) {
      rejected.push({ line: JSON.stringify(value), reason: "not an object" });
      continue;
    }

    const candidate = value as Record<string, unknown>;
    if (candidate["type"] !== "comment") {
      rejected.push({ line: JSON.stringify(value), reason: "unknown type" });
      continue;
    }

    const blockId = candidate["blockId"];
    if (typeof blockId !== "string" || !byId.has(blockId)) {
      rejected.push({ line: JSON.stringify(value), reason: "unknown block id" });
      continue;
    }

    const role = candidate["role"];
    if (typeof role !== "string" || !REVIEW_ROLES.includes(role as ReviewRole)) {
      rejected.push({ line: JSON.stringify(value), reason: "unknown role" });
      continue;
    }

    const reason =
      typeof candidate["reason"] === "string" ? candidate["reason"].trim() : "";
    if (reason === "" || reason.length > 160 || reason.includes("\n")) {
      rejected.push({ line: JSON.stringify(value), reason: "bad reason" });
      continue;
    }

    const block = byId.get(blockId);
    if (!block) continue;

    const rawQuote = typeof candidate["quote"] === "string" ? candidate["quote"] : "";
    // An inexact quote is not a reason to lose the comment: keep the quote text,
    // anchor to the block, and let the UI mark it unanchored.
    const anchored = anchorQuote(block.text, rawQuote);

    comments.push({
      blockId,
      role: role as ReviewRole,
      reason,
      quote: anchored.quote,
      prefix: anchored.prefix,
      suffix: anchored.suffix,
      unanchored: anchored.unanchored,
    });
  }

  const overCap = comments.length > cap;

  return {
    comments: comments.slice(0, cap),
    rejected,
    overCap,
  };
}

export function orphanedComments(
  comments: Annotation[],
  blocks: ReviewBlock[],
): Annotation[] {
  const known = new Set(blocks.map((block) => block.blockId));
  return comments.filter((comment) => !known.has(comment.blockId));
}

export function noSuggestionsNote(skipped: number): string {
  if (skipped <= 0) return "No usable suggestions.";
  return `No usable suggestions. Skipped ${skipped} invalid line${skipped === 1 ? "" : "s"}.`;
}
