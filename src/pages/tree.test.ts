import { describe, expect, it } from "vitest";

import type { PageSummary } from "../lib/ipc";
import {
  ancestorsOf,
  compactBreadcrumbs,
  moveTargets,
  pagePath,
  visibleRows,
} from "./tree";

function page(id: string, parentId: string | null, position: string): PageSummary {
  return {
    id,
    parentId,
    position,
    title: id,
    createdAt: "2026-12-04T00:00:00Z",
    updatedAt: "2026-12-04T00:00:00Z",
    deletedAt: null,
  };
}

const pages = [
  page("root-b", null, "V"),
  page("root-a", null, "F"),
  page("child-a1", "root-a", "F"),
  page("child-a2", "root-a", "V"),
  page("grandchild", "child-a2", "F"),
];

const ids = (rows: ReturnType<typeof visibleRows>) => rows.map((row) => row.page.id);

describe("visibleRows", () => {
  it("orders siblings by position and hides collapsed subtrees", () => {
    const rows = visibleRows(pages, new Set());
    expect(ids(rows)).toEqual(["root-a", "root-b"]);
    expect(rows[0]?.hasChildren).toBe(true);
  });

  it("reveals children one level at a time", () => {
    expect(ids(visibleRows(pages, new Set(["root-a"])))).toEqual([
      "root-a",
      "child-a1",
      "child-a2",
      "root-b",
    ]);

    expect(ids(visibleRows(pages, new Set(["root-a", "child-a2"])))).toEqual([
      "root-a",
      "child-a1",
      "child-a2",
      "grandchild",
      "root-b",
    ]);
  });

  it("tracks depth for indentation", () => {
    const rows = visibleRows(pages, new Set(["root-a", "child-a2"]));
    expect(rows.map((row) => row.depth)).toEqual([0, 1, 1, 2, 0]);
  });

  it("treats orphaned pages as roots", () => {
    const orphan = page("orphan", "missing-parent", "F");
    const rows = visibleRows([...pages, orphan], new Set());
    expect(ids(rows)).toContain("orphan");
  });

  it("does not loop forever on a cycle", () => {
    const cycle = [page("a", "b", "F"), page("b", "a", "F")];
    const rows = visibleRows(cycle, new Set(["a", "b"]));
    expect(ids(rows).length).toBeLessThanOrEqual(2);
  });
});

describe("ancestorsOf", () => {
  it("returns parents nearest first", () => {
    expect(ancestorsOf(pages, "grandchild")).toEqual(["child-a2", "root-a"]);
    expect(ancestorsOf(pages, "root-a")).toEqual([]);
  });
});

describe("moveTargets", () => {
  it("reorders among siblings and nests under the previous one", () => {
    const targets = moveTargets(pages, "child-a2");
    expect(targets.up).toEqual({ relation: "before", targetId: "child-a1" });
    expect(targets.down).toBeNull();
    expect(targets.right).toEqual({ relation: "inside", targetId: "child-a1" });
    expect(targets.left).toEqual({ relation: "after", targetId: "root-a" });
  });

  it("cannot move the first sibling up", () => {
    expect(moveTargets(pages, "child-a1").up).toBeNull();
  });

  it("cannot outdent a root page", () => {
    expect(moveTargets(pages, "root-a").left).toBeNull();
  });
});

describe("pagePath and compactBreadcrumbs", () => {
  it("builds root-to-leaf trails and uses live title overrides", () => {
    expect(pagePath(pages, "grandchild")).toEqual([
      { id: "root-a", title: "root-a" },
      { id: "child-a2", title: "child-a2" },
      { id: "grandchild", title: "grandchild" },
    ]);

    expect(pagePath(pages, "grandchild", "  Live Title  ")).toEqual([
      { id: "root-a", title: "root-a" },
      { id: "child-a2", title: "child-a2" },
      { id: "grandchild", title: "Live Title" },
    ]);
  });

  it("keeps up to 4 items and collapses middle items beyond depth 4 to first 2 and last 2", () => {
    const four = ["L1", "L2", "L3", "L4"].map((id) => ({ id, title: id }));
    expect(compactBreadcrumbs(four)).toEqual([
      { kind: "page", id: "L1", title: "L1", current: false },
      { kind: "page", id: "L2", title: "L2", current: false },
      { kind: "page", id: "L3", title: "L3", current: false },
      { kind: "page", id: "L4", title: "L4", current: true },
    ]);

    const six = ["L1", "L2", "L3", "L4", "L5", "L6"].map((id) => ({ id, title: id }));
    expect(compactBreadcrumbs(six)).toEqual([
      { kind: "page", id: "L1", title: "L1", current: false },
      { kind: "page", id: "L2", title: "L2", current: false },
      {
        kind: "ellipsis",
        hidden: [
          { id: "L3", title: "L3" },
          { id: "L4", title: "L4" },
        ],
      },
      { kind: "page", id: "L5", title: "L5", current: false },
      { kind: "page", id: "L6", title: "L6", current: true },
    ]);
  });
});
