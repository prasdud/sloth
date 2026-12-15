/**
 * Review comment anchoring: exact quoted substrings inside block text,
 * disambiguated by surrounding prefix/suffix context.
 */

export interface TextBlock {
  blockId: string;
  text: string;
}

export interface CommentAnchor {
  id: string;
  blockId: string;
  quote: string;
  prefix: string;
  suffix: string;
}

export interface QuotePosition {
  start: number;
  end: number;
}

export type AnchorStatus = "anchored" | "unanchored" | "orphaned";

export interface ResolvedAnchor {
  blockId: string;
  start: number;
  end: number;
  status: AnchorStatus;
}

const CONTEXT_RADIUS = 24;

function occurrences(text: string, quote: string): number[] {
  const starts: number[] = [];
  if (quote === "") return starts;
  let from = 0;
  while (from <= text.length - quote.length) {
    const index = text.indexOf(quote, from);
    if (index === -1) break;
    starts.push(index);
    from = index + Math.max(1, quote.length);
  }
  return starts;
}

/** Finds the quote in `text`, preferring the occurrence matching prefix/suffix. */
export function resolveQuoteInText(
  text: string,
  quote: string,
  prefix = "",
  suffix = "",
): QuotePosition | null {
  const starts = occurrences(text, quote);
  if (starts.length === 0) return null;
  if (starts.length === 1) {
    return { start: starts[0]!, end: starts[0]! + quote.length };
  }

  const exact = starts.filter((start) => {
    const before =
      prefix === "" || text.slice(Math.max(0, start - prefix.length), start) === prefix;
    const afterIndex = start + quote.length;
    const after =
      suffix === "" || text.slice(afterIndex, afterIndex + suffix.length) === suffix;
    return before && after;
  });
  const chosen = exact[0] ?? starts[0]!;
  return { start: chosen, end: chosen + quote.length };
}

export function contextAround(
  text: string,
  start: number,
  end: number,
): { prefix: string; suffix: string } {
  return {
    prefix: text.slice(Math.max(0, start - CONTEXT_RADIUS), start),
    suffix: text.slice(end, Math.min(text.length, end + CONTEXT_RADIUS)),
  };
}

/** Computes the stored quote/prefix/suffix fields for a new comment. */
export function anchorQuote(
  blockText: string,
  rawQuote: string,
): { quote: string; prefix: string; suffix: string; unanchored: boolean } {
  const quote = rawQuote.trim();
  if (quote === "") return { quote: "", prefix: "", suffix: "", unanchored: false };

  const position = resolveQuoteInText(blockText, quote);
  if (!position) return { quote, prefix: "", suffix: "", unanchored: true };

  const context = contextAround(blockText, position.start, position.end);
  return { quote, prefix: context.prefix, suffix: context.suffix, unanchored: false };
}

/** Resolves an annotation against the current leaf blocks. */
export function resolveAnchor(
  blocks: TextBlock[],
  anchor: Pick<CommentAnchor, "blockId" | "quote" | "prefix" | "suffix">,
): ResolvedAnchor {
  const block = blocks.find((candidate) => candidate.blockId === anchor.blockId);
  if (!block) {
    return { blockId: anchor.blockId, start: 0, end: 0, status: "orphaned" };
  }

  const quote = anchor.quote.trim();
  if (quote === "") {
    return {
      blockId: block.blockId,
      start: 0,
      end: block.text.length,
      status: "anchored",
    };
  }

  const position = resolveQuoteInText(block.text, quote, anchor.prefix, anchor.suffix);
  if (!position) {
    return { blockId: block.blockId, start: 0, end: 0, status: "unanchored" };
  }
  return { blockId: block.blockId, ...position, status: "anchored" };
}

/**
 * Finds where a comment should live after blocks were split or reordered.
 * Returns null when neither the quote nor the original block survives.
 */
export function reanchorAnchor(
  blocks: TextBlock[],
  anchor: Pick<CommentAnchor, "blockId" | "quote" | "prefix" | "suffix">,
): { blockId: string; prefix: string; suffix: string } | null {
  const quote = anchor.quote.trim();

  if (quote === "") {
    if (!blocks.some((block) => block.blockId === anchor.blockId)) return null;
    return { blockId: anchor.blockId, prefix: anchor.prefix, suffix: anchor.suffix };
  }

  const candidates: Array<{
    block: TextBlock;
    start: number;
    end: number;
    exact: boolean;
  }> = [];
  for (const block of blocks) {
    for (let from = 0; from <= block.text.length - quote.length;) {
      const index = block.text.indexOf(quote, from);
      if (index === -1) break;
      const before = block.text.slice(Math.max(0, index - anchor.prefix.length), index);
      const afterIndex = index + quote.length;
      const after = block.text.slice(afterIndex, afterIndex + anchor.suffix.length);
      const exact =
        (anchor.prefix === "" || before === anchor.prefix) &&
        (anchor.suffix === "" || after === anchor.suffix);
      candidates.push({
        block,
        start: index,
        end: afterIndex,
        exact,
      });
      from = index + Math.max(1, quote.length);
    }
  }

  if (candidates.length === 0) return null;
  const chosen = candidates.find((candidate) => candidate.exact) ?? candidates[0]!;
  const context = contextAround(chosen.block.text, chosen.start, chosen.end);
  return {
    blockId: chosen.block.blockId,
    prefix: context.prefix,
    suffix: context.suffix,
  };
}
