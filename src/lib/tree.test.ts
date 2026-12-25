import { describe, expect, it } from "vitest";
import {
  archivedRoots,
  canvasesInOrder,
  childrenOf,
  copyName,
  deletesOpenCanvas,
  orderAfter,
  stepOrder,
  dropTargetFor,
  fuzzyScore,
  isHidden,
  orderBeforeFirst,
  parentForNewItem,
  placeNode,
} from "./tree";
import type { LibraryNode } from "./types";

const node = (id: string, kind: LibraryNode["kind"], parentId: string | null, order: string, extra: Partial<LibraryNode> = {}): LibraryNode => ({
  id, kind, parentId, order, spaceId: "s1", name: id, createdAt: 0, updatedAt: 0, ...extra,
});

const base = [
  node("f1", "folder", null, "a0"),
  node("f2", "folder", null, "a1"),
  node("c1", "canvas", "f1", "a0"),
  node("c2", "canvas", "f1", "a1"),
  node("c3", "canvas", null, "a0"),
  node("sub", "folder", "f1", "a0"),
  node("c4", "canvas", "sub", "a0"),
];

const names = (nodes: LibraryNode[], parent: string | null) => childrenOf(nodes, "s1", parent).map((n) => n.id);

describe("placeNode", () => {
  it("reorders within a folder", () => {
    const out = placeNode(base, "c2", { spaceId: "s1", parentId: "f1", beforeId: "c1" });
    expect(names(out, "f1")).toEqual(["sub", "c2", "c1"]);
  });

  it("moves into another folder at the end", () => {
    const out = placeNode(base, "c3", { spaceId: "s1", parentId: "f2" });
    expect(names(out, "f2")).toEqual(["c3"]);
    expect(names(out, null)).toEqual(["f1", "f2"]);
  });

  it("refuses to move a folder into itself or its subfolder", () => {
    expect(placeNode(base, "f1", { spaceId: "s1", parentId: "f1" })).toBe(base);
    expect(placeNode(base, "f1", { spaceId: "s1", parentId: "sub" })).toBe(base);
  });

  it("moves a folder and its contents to another space", () => {
    const out = placeNode(base, "f1", { spaceId: "s2", parentId: null });
    expect(out.filter((n) => n.spaceId === "s2").map((n) => n.id).sort()).toEqual(["c1", "c2", "c4", "f1", "sub"]);
    expect(canvasesInOrder(out, "s2").map((n) => n.id)).toEqual(["c4", "c1", "c2"]);
  });

  it("puts a canvas dropped before a folder at the start of the canvases", () => {
    const out = placeNode(base, "c1", { spaceId: "s1", parentId: null, beforeId: "f2" });
    expect(names(out, null)).toEqual(["f1", "f2", "c1", "c3"]);
  });
});

describe("archive helpers", () => {
  it("hides archived branches and lists only their tops", () => {
    const nodes = base.map((n) => (n.id === "f1" ? { ...n, archivedAt: 5 } : n.id === "c4" ? { ...n, archivedAt: 6 } : n));
    expect(isHidden(nodes, "c1")).toBe(true);
    expect(isHidden(nodes, "c3")).toBe(false);
    expect(archivedRoots(nodes, "s1").map((n) => n.id)).toEqual(["f1"]);
    expect(canvasesInOrder(nodes, "s1").map((n) => n.id)).toEqual(["c3"]);
  });
});

describe("dropTargetFor", () => {
  const nodes: LibraryNode[] = [
    node("f1", "folder", null, "a0"),
    node("f2", "folder", null, "a1"),
    node("c1", "canvas", null, "a0"),
    node("c2", "canvas", null, "a1"),
    node("c3", "canvas", "f1", "a0"),
  ];
  const apply = (dragId: string, overId: string, zone: "before" | "after" | "into") => {
    const t = dropTargetFor(nodes, dragId, overId, zone);
    return t ? childrenOf(placeNode(nodes, dragId, t), "s1", t.parentId).map((n) => n.id) : null;
  };

  it("places after a sibling of the same kind", () => {
    expect(apply("c1", "c2", "after")).toEqual(["f1", "f2", "c2", "c1"]);
    expect(apply("f1", "f2", "after")).toEqual(["f2", "f1", "c1", "c2"]);
  });
  it("puts a canvas dropped after a folder first among canvases", () => {
    expect(apply("c2", "f2", "after")).toEqual(["f1", "f2", "c2", "c1"]);
  });
  it("moves into a folder from its middle", () => {
    expect(apply("c1", "f1", "into")).toEqual(["c3", "c1"]);
  });
  it("refuses drops on itself or into its own folder", () => {
    expect(dropTargetFor(nodes, "f1", "c3", "before")).toBeNull();
    expect(dropTargetFor(nodes, "c1", "c1", "after")).toBeNull();
    expect(dropTargetFor(nodes, "c1", "c2", "into")).toBeNull();
  });
});

describe("fuzzyScore", () => {
  it("matches characters in order and ranks prefixes first", () => {
    expect(fuzzyScore("Architecture", "arch")).not.toBeNull();
    expect(fuzzyScore("Architecture", "xyz")).toBeNull();
    expect(fuzzyScore("Architecture", "arch")!).toBeGreaterThan(fuzzyScore("Search archive", "arch")!);
    expect(fuzzyScore("Import flow", "imfl")).not.toBeNull();
  });
});

describe("new canvases", () => {
  it("go into the folder last clicked, if it is still there", () => {
    expect(parentForNewItem(base, "s1", "f2", "c1")).toBe("f2");
    expect(parentForNewItem(base, "s1", "sub", "c3")).toBe("sub");
  });

  it("go to the space root when the root was clicked", () => {
    expect(parentForNewItem(base, "s1", null, "c1")).toBeNull();
  });

  it("fall back to the open canvas's folder", () => {
    expect(parentForNewItem(base, "s1", undefined, "c1")).toBe("f1");
    expect(parentForNewItem(base, "s1", "gone", "c4")).toBe("sub");
    expect(parentForNewItem(base, "s1", "c2", "c3")).toBeNull(); // a canvas isn't a folder
    const archived = base.map((n) => (n.id === "f2" ? { ...n, archivedAt: 1 } : n));
    expect(parentForNewItem(archived, "s1", "f2", "c1")).toBe("f1");
    expect(parentForNewItem(base, "s2", "f2", undefined)).toBeNull(); // folder from another space
  });

  it("are ordered before the first sibling, keeping the rest in place", () => {
    const order = orderBeforeFirst(childrenOf(base, "s1", "f1"));
    const out = [...base, node("new", "canvas", "f1", order)];
    expect(names(out, "f1")).toEqual(["sub", "new", "c1", "c2"]);
    expect(orderBeforeFirst([])).toBe("a0");
    // A new folder lands first among the folders.
    const folderOrder = orderBeforeFirst(childrenOf(base, "s1", null));
    const withFolder = [...base, node("newf", "folder", null, folderOrder)];
    expect(names(withFolder, null)).toEqual(["newf", "f1", "f2", "c3"]);
  });
});

describe("duplicate and reorder helpers", () => {
  const mk = (id: string, order: string, kind: "canvas" | "folder" = "canvas"): LibraryNode => ({
    id, spaceId: "s", parentId: null, kind, name: id, order, createdAt: 0, updatedAt: 0,
  });
  it("orders a copy right after the original", () => {
    const nodes = [mk("a", "a0"), mk("b", "a1"), mk("c", "a2")];
    const key = orderAfter(nodes, "a");
    expect(key > "a0" && key < "a1").toBe(true);
    expect(orderAfter(nodes, "c") > "a2").toBe(true);
  });
  it("names copies without clashing", () => {
    expect(copyName("Plan", ["Plan"])).toBe("Plan copy");
    expect(copyName("Plan", ["Plan", "Plan copy", "Plan copy 2"])).toBe("Plan copy 3");
  });
  it("steps an item left and right", () => {
    const items = [{ id: "x", order: "a0" }, { id: "y", order: "a1" }, { id: "z", order: "a2" }];
    const left = stepOrder(items, "y", -1)!.get("y")!;
    expect(left < "a0").toBe(true);
    const right = stepOrder(items, "y", 1)!.get("y")!;
    expect(right > "a2").toBe(true);
    expect(stepOrder(items, "x", -1)).toBeNull();
    expect(stepOrder(items, "z", 1)).toBeNull();
  });
});

describe("deletesOpenCanvas", () => {
  const nodes = [
    node("f", "folder", null, "a0"),
    node("c1", "canvas", "f", "a0"),
    node("c2", "canvas", null, "a1"),
  ];
  it("is true for the open canvas itself", () => {
    expect(deletesOpenCanvas(nodes, "c2", "c2")).toBe(true);
  });
  it("is true for a folder that holds the open canvas", () => {
    expect(deletesOpenCanvas(nodes, "c1", "f")).toBe(true);
  });
  it("is false for another canvas, or when no canvas is open", () => {
    expect(deletesOpenCanvas(nodes, "c1", "c2")).toBe(false);
    expect(deletesOpenCanvas(nodes, undefined, "c2")).toBe(false);
  });
});

describe("equal order keys (two Macs added items while apart)", () => {
  const tied = [
    node("a", "canvas", null, "a0"),
    node("b", "canvas", null, "a0"),
    node("c", "canvas", null, "a0"),
    node("d", "canvas", null, "a1"),
    node("e", "canvas", null, "a2"),
  ];
  it("sort by id", () => {
    expect(names([tied[2], tied[1], tied[0]], null)).toEqual(["a", "b", "c"]);
  });
  it("make room for an item dropped between them", () => {
    const out = placeNode(tied, "e", { spaceId: "s1", parentId: null, beforeId: "b" });
    expect(names(out, null)).toEqual(["a", "e", "b", "c", "d"]);
  });
  it("let an item step in between them, and past them", () => {
    const step = (id: string, by: 1 | -1) => {
      const orders = stepOrder(tied, id, by)!;
      return names(tied.map((n) => ({ ...n, order: orders.get(n.id) ?? n.order })), null);
    };
    expect(step("d", -1)).toEqual(["a", "b", "d", "c", "e"]);
    expect(step("c", -1)).toEqual(["a", "c", "b", "d", "e"]);
    expect(step("a", 1)).toEqual(["b", "a", "c", "d", "e"]);
  });
  it("don't break duplicating", () => {
    const copy = node("copy", "canvas", null, orderAfter(tied, "a"));
    expect(names([...tied, copy], null)).toEqual(["a", "b", "c", "copy", "d", "e"]);
  });
});
