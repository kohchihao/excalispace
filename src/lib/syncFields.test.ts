import { describe, expect, it } from "vitest";
import { stampChanges } from "./syncFields";
import type { Library, LibraryNode, Space } from "./types";

const space = (id: string): Space => ({ id, name: id, icon: "S", color: "#fff", order: "a0" });
const node = (id: string, extra: Partial<LibraryNode> = {}): LibraryNode => ({
  id, kind: "canvas", parentId: null, order: "a0", spaceId: "s1", name: id, createdAt: 1, updatedAt: 1, ...extra,
});
const lib = (nodes: LibraryNode[], extra: Partial<Library> = {}): Library => ({
  version: 1, spaces: [space("s1")], nodes, activeSpaceId: "s1", lastCanvasBySpace: {}, ...extra,
});
const edit = (before: Library, id: string, patch: Partial<LibraryNode>) =>
  stampChanges(before, { ...before, nodes: before.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }, 50);
const changed = (l: Library) => [...l.spaces, ...l.nodes].filter((x) => x.changedAt === 50).map((x) => x.id);

describe("stampChanges", () => {
  const before = lib([node("a"), node("b"), node("f", { kind: "folder" })]);

  it("stamps what syncs, and only what changed", () => {
    expect(changed(edit(before, "a", { name: "New" }))).toEqual(["a"]);
    expect(changed(edit(before, "a", { parentId: "f" }))).toEqual(["a"]);
    expect(changed(edit(before, "a", { archivedAt: 9 }))).toEqual(["a"]);
  });

  it("leaves out what each Mac keeps to itself", () => {
    expect(changed(edit(before, "f", { collapsed: true }))).toEqual([]);
    expect(changed(edit(before, "a", { updatedAt: 99 }))).toEqual([]);
    expect(changed(edit(before, "a", { pinned: false }))).toEqual([]);
  });

  it("doesn't stamp what only follows its folder to another space", () => {
    const inside = lib([node("a", { parentId: "f" }), node("f", { kind: "folder" })]);
    const moved = stampChanges(inside, { ...inside, nodes: inside.nodes.map((n) => ({ ...n, spaceId: "s2" })) }, 50);
    expect(changed(moved)).toEqual(["f"]);
  });

  it("notes deletions, and forgets them when the item is back", () => {
    const gone = stampChanges(before, { ...before, nodes: before.nodes.slice(1) }, 50);
    expect(gone.deleted).toEqual({ a: 50 });
    expect(stampChanges(gone, { ...gone, nodes: before.nodes }, 60).deleted).toEqual({});
  });

  it("keeps the library as it is when nothing that syncs changed", () => {
    const next = { ...before, activeSpaceId: "s1" };
    expect(stampChanges(before, next, 50)).toBe(next);
  });
});
