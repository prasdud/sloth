/**
 * Derived AI units. The editor document stays paragraph/block based; these
 * sentence-level units exist only for one AI request or Refactor plan.
 */

export interface PmNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: PmNode[];
  text?: string;
  marks?: unknown[];
}

export interface AiUnitBase {
  /** Unique within the request. */
  unitId: string;
  blockId: string;
  type: string;
  /** Exact plain-text slice; whitespace at boundaries is kept. */
  text: string;
  atomic: boolean;
}

export interface ParagraphUnit extends AiUnitBase {
  atomic: false;
  start: number;
  end: number;
  /** Inline content slice, preserving marks and hard breaks. */
  content: PmNode[];
}

export interface AtomicUnit extends AiUnitBase {
  atomic: true;
  node: PmNode;
}

export type AiUnit = ParagraphUnit | AtomicUnit;

const SENTENCE_END = /[.!?。！？]+["'”’)\]]*(?=\s|$)/g;
const CLAUSE_PUNCTUATION = /[,;:，；：]/;
const MAX_UNIT_WORDS = 60;
const WHITESPACE = /\s/;

export function parseDoc(docJson: string): PmNode | null {
  try {
    const parsed = JSON.parse(docJson) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    return parsed as PmNode;
  } catch {
    return null;
  }
}

export function textOf(node: PmNode): string {
  if (node.type === "hardBreak") return "\n";
  if (typeof node.text === "string") return node.text;
  return (node.content ?? []).map(textOf).join("");
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function consumeWhitespace(text: string, index: number): number {
  let end = index;
  while (end < text.length && WHITESPACE.test(text[end] ?? "")) end += 1;
  return end;
}

function sentenceBoundaries(text: string): number[] {
  const points = new Set<number>();

  SENTENCE_END.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SENTENCE_END.exec(text)) !== null) {
    points.add(match.index + match[0].length);
    if (match[0].length === 0) SENTENCE_END.lastIndex += 1;
  }

  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "\n") points.add(index + 1);
  }

  return [...points].sort((a, b) => a - b);
}

function splitLongRange(
  text: string,
  start: number,
  end: number,
  ranges: Array<{ start: number; end: number }>,
): void {
  let cursor = start;
  while (cursor < end) {
    const slice = text.slice(cursor, end);
    const tokens = [...slice.matchAll(/\S+/g)];
    if (tokens.length <= MAX_UNIT_WORDS) {
      ranges.push({ start: cursor, end });
      return;
    }

    const sixtieth = tokens[MAX_UNIT_WORDS - 1];
    const hardCut = cursor + (sixtieth?.index ?? 0) + (sixtieth?.[0].length ?? 0);
    let clauseCut = -1;
    for (let index = hardCut - 1; index > cursor; index -= 1) {
      if (CLAUSE_PUNCTUATION.test(text[index] ?? "")) {
        clauseCut = index + 1;
        break;
      }
    }

    const boundary = clauseCut > cursor ? clauseCut : hardCut;
    const next = consumeWhitespace(text, boundary);
    ranges.push({ start: cursor, end: Math.min(next, end) });
    cursor = Math.min(next, end);
  }
}

/** Ordered contiguous ranges partitioning the whole text. */
export function segmentRanges(text: string): Array<{ start: number; end: number }> {
  if (text.length === 0) return [];

  const raw: Array<{ start: number; end: number }> = [];
  let start = 0;
  for (const point of sentenceBoundaries(text)) {
    if (point <= start) continue;
    const end = consumeWhitespace(text, point);
    raw.push({ start, end: Math.min(end, text.length) });
    start = Math.min(end, text.length);
  }
  if (start < text.length) raw.push({ start, end: text.length });

  // Merge whitespace-only fragments into the previous range so no unit is blank.
  const merged: Array<{ start: number; end: number }> = [];
  for (const range of raw) {
    if (text.slice(range.start, range.end).trim() === "" && merged.length > 0) {
      merged[merged.length - 1]!.end = range.end;
    } else {
      merged.push({ ...range });
    }
  }

  const ranges: Array<{ start: number; end: number }> = [];
  for (const range of merged) {
    if (wordCount(text.slice(range.start, range.end)) > MAX_UNIT_WORDS) {
      splitLongRange(text, range.start, range.end, ranges);
    } else {
      ranges.push(range);
    }
  }

  return ranges.length > 0 ? ranges : [{ start: 0, end: text.length }];
}

/** Slices inline content by plain-text character offsets (UTF-16 code units). */
export function sliceInline(content: PmNode[], start: number, end: number): PmNode[] {
  const out: PmNode[] = [];
  let cursor = 0;

  for (const node of content) {
    const text = typeof node.text === "string" ? node.text : textOf(node);
    const length = text.length;
    const overlapStart = Math.max(start, cursor);
    const overlapEnd = Math.min(end, cursor + length);

    if (overlapEnd > overlapStart) {
      if (typeof node.text === "string") {
        const clone = structuredClone(node);
        clone.text = text.slice(overlapStart - cursor, overlapEnd - cursor);
        out.push(clone);
      } else {
        out.push(structuredClone(node));
      }
    }

    cursor += length;
  }

  return mergeAdjacentText(out);
}

/** Removes leading/trailing whitespace without touching marks or hard breaks. */
export function trimInline(content: PmNode[]): PmNode[] {
  const nodes = content.map((node) => structuredClone(node));

  while (nodes.length > 0) {
    const first = nodes[0]!;
    if (typeof first.text !== "string") break;
    first.text = first.text.trimStart();
    if (first.text !== "") break;
    nodes.shift();
  }

  while (nodes.length > 0) {
    const last = nodes[nodes.length - 1]!;
    if (typeof last.text !== "string") break;
    last.text = last.text.trimEnd();
    if (last.text !== "") break;
    nodes.pop();
  }

  return mergeAdjacentText(nodes);
}

/**
 * Joins units into inline content with a single space between units. Used when
 * Refactor groups or moves segments into a paragraph.
 */
export function joinInline(groups: PmNode[][]): PmNode[] {
  const out: PmNode[] = [];
  let hasContent = false;

  for (const group of groups) {
    const trimmed = trimInline(group);
    if (trimmed.length === 0) continue;
    if (hasContent) out.push({ type: "text", text: " " });
    out.push(...trimmed);
    hasContent = true;
  }

  return mergeAdjacentText(out);
}

function sameMarks(a: PmNode, b: PmNode): boolean {
  return JSON.stringify(a.marks ?? null) === JSON.stringify(b.marks ?? null);
}

function mergeAdjacentText(nodes: PmNode[]): PmNode[] {
  const out: PmNode[] = [];
  for (const node of nodes) {
    const previous = out[out.length - 1];
    if (
      previous &&
      previous.type === "text" &&
      node.type === "text" &&
      typeof previous.text === "string" &&
      typeof node.text === "string" &&
      sameMarks(previous, node)
    ) {
      previous.text += node.text;
      continue;
    }
    if (node.type === "text" && node.text === "") continue;
    out.push(node);
  }
  return out;
}

export function buildAiUnits(docJson: string): AiUnit[] {
  const doc = parseDoc(docJson);
  if (!doc) return [];

  const units: AiUnit[] = [];
  for (const block of doc.content ?? []) {
    const blockId = block.attrs?.["blockId"];
    if (typeof blockId !== "string") continue;
    const type = block.type ?? "block";
    const text = textOf(block);

    if (type === "paragraph" && text.trim() !== "") {
      const ranges = segmentRanges(text);
      ranges.forEach((range, index) => {
        units.push({
          unitId: `${blockId}:${index}`,
          blockId,
          type: "paragraph",
          text: text.slice(range.start, range.end),
          atomic: false,
          start: range.start,
          end: range.end,
          content: sliceInline(block.content ?? [], range.start, range.end),
        });
      });
      continue;
    }

    units.push({
      unitId: `${blockId}:0`,
      blockId,
      type,
      text,
      atomic: true,
      node: structuredClone(block),
    });
  }

  return units;
}

export function unitsWordCount(units: AiUnit[]): number {
  return units.reduce((total, unit) => total + wordCount(unit.text), 0);
}

export function blockUnits(docJson: string): Array<{ blockId: string; text: string }> {
  return buildAiUnits(docJson).map((unit) => ({
    blockId: unit.blockId,
    text: unit.text,
  }));
}
