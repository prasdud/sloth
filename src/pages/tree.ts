import type { PageSummary } from "../lib/ipc";

export interface TreeNode {
  page: PageSummary;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
}

/**
 * Flattens pages into the rows the sidebar renders, depth-first in sibling
 * order. Collapsed parents hide their descendants. Orphaned pages (a parent id
 * that is not in the list) are treated as roots so nothing can disappear.
 */
export function visibleRows(pages: PageSummary[], expanded: Set<string>): TreeNode[] {
  const byParent = new Map<string | null, PageSummary[]>();
  const known = new Set(pages.map((page) => page.id));

  for (const page of pages) {
    const parent =
      page.parentId !== null && known.has(page.parentId) ? page.parentId : null;
    const siblings = byParent.get(parent);
    if (siblings) {
      siblings.push(page);
    } else {
      byParent.set(parent, [page]);
    }
  }

  for (const siblings of byParent.values()) {
    siblings.sort((a, b) =>
      a.position < b.position ? -1 : a.position > b.position ? 1 : 0,
    );
  }

  const rows: TreeNode[] = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null, depth: number) => {
    for (const page of byParent.get(parentId) ?? []) {
      if (visited.has(page.id)) continue;
      visited.add(page.id);

      const children = byParent.get(page.id) ?? [];
      const isExpanded = expanded.has(page.id);
      rows.push({
        page,
        depth,
        hasChildren: children.length > 0,
        expanded: isExpanded,
      });

      if (isExpanded) {
        walk(page.id, depth + 1);
      }
    }
  };

  walk(null, 0);
  return rows;
}

/** Every ancestor id of a page, nearest first. Used to reveal a search result. */
export function ancestorsOf(pages: PageSummary[], id: string): string[] {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const ancestors: string[] = [];
  let current = byId.get(id)?.parentId ?? null;
  const guard = new Set<string>([id]);

  while (current && !guard.has(current)) {
    guard.add(current);
    ancestors.push(current);
    current = byId.get(current)?.parentId ?? null;
  }

  return ancestors;
}

export interface BreadcrumbItem {
  id: string;
  title: string;
}

export type BreadcrumbSegment =
  | { kind: "page"; id: string; title: string; current: boolean }
  | { kind: "ellipsis"; hidden: BreadcrumbItem[] };

/**
 * Returns the full path of pages from the root ancestor down to `id`.
 * Uses `currentTitle` when provided so live title edits reflect immediately.
 */
export function pagePath(
  pages: PageSummary[],
  id: string,
  currentTitle?: string,
): BreadcrumbItem[] {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const target = byId.get(id);
  if (!target) {
    return currentTitle !== undefined
      ? [{ id, title: currentTitle.trim() || "Untitled" }]
      : [];
  }

  const trail: BreadcrumbItem[] = [];
  const guard = new Set<string>();
  let cursor: PageSummary | undefined = target;

  while (cursor && !guard.has(cursor.id)) {
    guard.add(cursor.id);
    const title =
      cursor.id === id && currentTitle !== undefined
        ? currentTitle.trim() || "Untitled"
        : cursor.title || "Untitled";
    trail.push({ id: cursor.id, title });
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }

  return trail.reverse();
}

/**
 * Keeps up to 4 breadcrumbs verbatim; beyond 4, preserves the first 2 and last 2
 * items with an ellipsis segment summarizing the collapsed middle levels.
 */
export function compactBreadcrumbs(trail: BreadcrumbItem[]): BreadcrumbSegment[] {
  if (trail.length <= 4) {
    return trail.map((item, index) => ({
      kind: "page",
      id: item.id,
      title: item.title,
      current: index === trail.length - 1,
    }));
  }

  const head = trail.slice(0, 2).map((item) => ({
    kind: "page" as const,
    id: item.id,
    title: item.title,
    current: false,
  }));
  const hidden = trail.slice(2, trail.length - 2);
  const tail = trail.slice(trail.length - 2).map((item, index) => ({
    kind: "page" as const,
    id: item.id,
    title: item.title,
    current: index === 1,
  }));

  return [...head, { kind: "ellipsis", hidden }, ...tail];
}

export interface MoveTargets {
  up: { relation: "before"; targetId: string } | null;
  down: { relation: "after"; targetId: string } | null;
  right: { relation: "inside"; targetId: string } | null;
  left: { relation: "after"; targetId: string } | null;
}

/**
 * Keyboard move targets for the sidebar: up/down reorder among siblings, right
 * nests under the previous sibling, left outdents to after the parent.
 */
export function moveTargets(pages: PageSummary[], id: string): MoveTargets {
  const page = pages.find((candidate) => candidate.id === id);
  if (!page) {
    return { up: null, down: null, right: null, left: null };
  }

  const siblings = pages
    .filter((candidate) => candidate.parentId === page.parentId)
    .sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));

  const index = siblings.findIndex((candidate) => candidate.id === id);
  const previous = index > 0 ? siblings[index - 1] : undefined;
  const next =
    index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : undefined;

  return {
    up: previous ? { relation: "before", targetId: previous.id } : null,
    down: next ? { relation: "after", targetId: next.id } : null,
    right: previous ? { relation: "inside", targetId: previous.id } : null,
    left: page.parentId ? { relation: "after", targetId: page.parentId } : null,
  };
}
