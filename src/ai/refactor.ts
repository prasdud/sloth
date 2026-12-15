import { uuidv7 } from "../editor/uuid";
import {
  buildAiUnits,
  joinInline,
  parseDoc,
  textOf,
  unitsWordCount,
  type AiUnit,
  type AtomicUnit,
  type ParagraphUnit,
  type PmNode,
} from "./segments";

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
  | { kind: "paragraph"; unitIds: string[] }
  | { kind: "block"; unitId: string }
  | { kind: "label"; text: string; level: 2 | 3 };

export interface RefactorFlag {
  unitId: string;
  role: RefactorRole;
  reason: string;
}

export interface RefactorPlan {
  outline: OutlineItem[];
  cuts: string[];
  flags: RefactorFlag[];
}

export interface PlanValidation {
  plan: RefactorPlan | null;
  errors: string[];
}

export interface AppliedFlag {
  blockId: string;
  role: RefactorRole;
  reason: string;
}

export interface AppliedPlan {
  docJson: string;
  cutBlocks: string[];
  flags: AppliedFlag[];
}

export function buildRefactorPayload(pageTitle: string, docJson: string) {
  const units = buildAiUnits(docJson);
  const words = unitsWordCount(units);

  return {
    payload: {
      mode: "refactor" as const,
      pageTitle,
      roles: [...REFACTOR_ROLES],
      units: units.map((unit) => ({
        unitId: unit.unitId,
        blockId: unit.blockId,
        type: unit.type,
        text: unit.text.trim(),
      })),
    },
    units,
    words,
    tooLong: words > MAX_WORDS,
  };
}

function isParagraphUnit(unit: AiUnit | undefined): unit is ParagraphUnit {
  return unit !== undefined && unit.type === "paragraph" && !unit.atomic;
}

function isAtomicUnit(unit: AiUnit | undefined): unit is AtomicUnit {
  return unit !== undefined && unit.atomic;
}

/**
 * Applies the refactor contract to units. Any violation invalidates the whole
 * plan: a structural edit must be provably complete before the user sees it.
 */
export function validatePlan(objects: unknown[], units: AiUnit[]): PlanValidation {
  const known = new Map(units.map((unit) => [unit.unitId, unit]));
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
          if (typeof item !== "object" || item === null) {
            errors.push("the outline has an invalid item");
            continue;
          }
          const entry = item as Record<string, unknown>;
          if (entry["kind"] === "paragraph") {
            const unitIds = entry["unitIds"];
            if (!Array.isArray(unitIds) || unitIds.length === 0) {
              errors.push("a paragraph item has no unit IDs");
              continue;
            }
            const parsedIds: string[] = [];
            for (const unitId of unitIds) {
              if (typeof unitId !== "string" || !known.has(unitId)) {
                errors.push("the outline references an unknown unit");
                continue;
              }
              if (!isParagraphUnit(known.get(unitId))) {
                errors.push("a paragraph item references a non-paragraph unit");
                continue;
              }
              parsedIds.push(unitId);
            }
            if (parsedIds.length > 0) {
              parsed.push({ kind: "paragraph", unitIds: parsedIds });
            }
          } else if (entry["kind"] === "block") {
            const unitId = entry["unitId"];
            if (typeof unitId !== "string" || !known.has(unitId)) {
              errors.push("the outline references an unknown unit");
              continue;
            }
            if (!isAtomicUnit(known.get(unitId))) {
              errors.push("a block item references a paragraph unit");
              continue;
            }
            parsed.push({ kind: "block", unitId });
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
        const ids = candidate["unitIds"];
        if (!Array.isArray(ids)) {
          errors.push("the cuts line has no unitIds array");
          break;
        }
        const parsed: string[] = [];
        for (const id of ids) {
          if (typeof id !== "string" || !known.has(id)) {
            errors.push("the cuts line references an unknown unit");
            continue;
          }
          parsed.push(id);
        }
        cuts = parsed;
        break;
      }
      case "flag": {
        const unitId = candidate["unitId"];
        const role = candidate["role"];
        const reason =
          typeof candidate["reason"] === "string" ? candidate["reason"].trim() : "";
        if (typeof unitId !== "string" || !known.has(unitId)) {
          errors.push("a flag references an unknown unit");
        } else if (
          typeof role !== "string" ||
          !REFACTOR_ROLES.includes(role as RefactorRole)
        ) {
          errors.push("a flag has an unknown role");
        } else if (reason === "" || reason.length > 160 || reason.includes("\n")) {
          errors.push("a flag reason is not one line of 1-160 characters");
        } else {
          flags.push({ unitId, role: role as RefactorRole, reason });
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
  const kept = outline.flatMap((item) =>
    item.kind === "paragraph" ? item.unitIds : item.kind === "block" ? [item.unitId] : [],
  );

  if (labels.length > MAX_LABELS) errors.push("too many labels");

  // Coverage invariant: every unit exactly once across outline + cuts.
  const seen = new Map<string, number>();
  for (const id of [...kept, ...cuts]) {
    seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  for (const unit of units) {
    const count = seen.get(unit.unitId) ?? 0;
    if (count === 0) errors.push(`unit ${unit.unitId} is missing from the plan`);
    if (count > 1) errors.push(`unit ${unit.unitId} appears more than once`);
  }
  for (const [id, count] of seen) {
    if (!known.has(id) && count > 0) errors.push(`unknown unit ${id} in the plan`);
  }
  if (kept.length === 0) errors.push("the plan keeps no units");

  if (errors.length > 0) {
    return { plan: null, errors };
  }

  return { plan: { outline, cuts, flags }, errors };
}

/**
 * True when validation failed because the plan is incomplete (missing outline
 * or cuts lines, or units missing from coverage).
 */
export function isIncompletePlan(errors: string[]): boolean {
  return errors.some(
    (error) =>
      error === "no outline line" ||
      error === "no cuts line" ||
      (error.startsWith("unit ") && error.endsWith(" is missing from the plan")),
  );
}

function asDoc(sourceDocJson: string): PmNode {
  const doc = parseDoc(sourceDocJson);
  if (!doc) throw new Error("the source document is not valid JSON");
  return doc;
}

/**
 * Builds the new document from source unit slices: paragraph groups combine
 * inline content verbatim, atomic blocks are cloned, cuts move to the pile.
 */
export function applyPlan(sourceDocJson: string, plan: RefactorPlan): AppliedPlan {
  const source = asDoc(sourceDocJson);
  const units = buildAiUnits(sourceDocJson);
  const byUnit = new Map(units.map((unit) => [unit.unitId, unit]));

  const usedSourceIds = new Set<string>();
  const pieceId = (sourceBlockId: string): string => {
    if (!usedSourceIds.has(sourceBlockId)) {
      usedSourceIds.add(sourceBlockId);
      return sourceBlockId;
    }
    return uuidv7();
  };

  const content: PmNode[] = [];
  const unitToBlockId = new Map<string, string>();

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

    if (item.kind === "paragraph") {
      const group = item.unitIds.map((unitId) => byUnit.get(unitId));
      if (group.some((unit) => !isParagraphUnit(unit))) {
        throw new Error("a paragraph item references a non-paragraph unit");
      }
      const paragraphs = group as ParagraphUnit[];
      const first = paragraphs[0]!;
      const blockId = pieceId(first.blockId);
      content.push({
        type: "paragraph",
        attrs: { blockId },
        content: joinInline(paragraphs.map((unit) => unit.content)),
      });
      for (const unit of paragraphs) unitToBlockId.set(unit.unitId, blockId);
      continue;
    }

    const unit = byUnit.get(item.unitId);
    if (!isAtomicUnit(unit)) {
      throw new Error(`atomic unit ${item.unitId} vanished from the document`);
    }
    const node = structuredClone(unit.node);
    const blockId = pieceId(unit.blockId);
    node.attrs = { ...(node.attrs ?? {}), blockId };
    content.push(node);
    unitToBlockId.set(unit.unitId, blockId);
  }

  const cutBlocks: string[] = [];
  for (const unitId of plan.cuts) {
    const unit = byUnit.get(unitId);
    if (!unit) throw new Error(`cut unit ${unitId} vanished from the document`);
    if (unit.atomic) {
      const node = structuredClone(unit.node);
      const blockId = pieceId(unit.blockId);
      node.attrs = { ...(node.attrs ?? {}), blockId };
      cutBlocks.push(JSON.stringify(node));
    } else {
      const blockId = pieceId(unit.blockId);
      const node: PmNode = {
        type: "paragraph",
        attrs: { blockId },
        content: joinInline([unit.content]),
      };
      cutBlocks.push(JSON.stringify(node));
    }
  }

  const flags: AppliedFlag[] = [];
  for (const flag of plan.flags) {
    const blockId = unitToBlockId.get(flag.unitId);
    if (blockId) {
      flags.push({ blockId, role: flag.role, reason: flag.reason });
    }
  }

  return {
    docJson: JSON.stringify({ ...source, content }),
    cutBlocks,
    flags,
  };
}

/** Compares the text of every intact block with its source (legacy helper). */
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

/**
 * Verifies every kept paragraph group and atomic block against the source
 * slice it came from, including inline marks and hard breaks.
 */
export function verifyPlanVerbatim(
  sourceDocJson: string,
  appliedDocJson: string,
  plan: RefactorPlan,
): { ok: boolean; mismatched: string[] } {
  const source = parseDoc(sourceDocJson);
  const applied = parseDoc(appliedDocJson);
  if (!source || !applied) return { ok: false, mismatched: ["document"] };

  const units = buildAiUnits(sourceDocJson);
  const byUnit = new Map(units.map((unit) => [unit.unitId, unit]));
  const appliedNodes = applied.content ?? [];
  const mismatched: string[] = [];
  let index = 0;

  for (const item of plan.outline) {
    const actual = appliedNodes[index];
    index += 1;
    if (!actual) {
      mismatched.push("missing-node");
      continue;
    }

    if (item.kind === "label") {
      if (
        actual.type !== "heading" ||
        actual.attrs?.["provisional"] !== true ||
        textOf(actual) !== item.text
      ) {
        mismatched.push("label");
      }
      continue;
    }

    if (item.kind === "paragraph") {
      const group = item.unitIds.map((unitId) => byUnit.get(unitId));
      if (group.some((unit) => !isParagraphUnit(unit))) {
        mismatched.push(...item.unitIds);
        continue;
      }
      const paragraphs = group as ParagraphUnit[];
      const expected = joinInline(paragraphs.map((unit) => unit.content));
      const actualContent = actual.content ?? [];
      if (
        actual.type !== "paragraph" ||
        JSON.stringify(actualContent) !== JSON.stringify(expected)
      ) {
        mismatched.push(paragraphs[0]?.blockId ?? item.unitIds[0]!);
      }
      continue;
    }

    const unit = byUnit.get(item.unitId);
    if (!isAtomicUnit(unit)) {
      mismatched.push(item.unitId);
      continue;
    }
    const expected = unit.node;
    if (
      actual.type !== expected.type ||
      JSON.stringify(actual.content ?? []) !== JSON.stringify(expected.content ?? [])
    ) {
      mismatched.push(unit.blockId);
    }
  }

  if (index !== appliedNodes.length) mismatched.push("extra-node");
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

/** Text for one unit in the current document, or a fallback for previews. */
export function unitPreviewText(docJson: string, unitId: string): string {
  const unit = buildAiUnits(docJson).find((candidate) => candidate.unitId === unitId);
  return unit ? unit.text.trim() : "(missing unit)";
}
