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
