import { describe, expect, it } from "vitest";
import { applyBatch, type SyncBatch, type SyncItem } from "./applySync";
import { planCopy } from "./syncCopy";
import type { Library, LibraryNode, Space } from "./types";

const space = (id: string, order = "a0"): Space => ({ id, name: id, icon: "S", color: "#fff", order });
const node = (id: string, extra: Partial<LibraryNode> = {}): LibraryNode => ({
  id, kind: "canvas", parentId: null, order: "a0", spaceId: "s1", name: id, createdAt: 1, updatedAt: 1, ...extra,
});
const lib = (nodes: LibraryNode[], extra: Partial<Library> = {}): Library => ({
  version: 1, spaces: [space("s1")], nodes, activeSpaceId: "s1", lastCanvasBySpace: { s1: nodes[0]?.id }, ...extra,
});
const batch = (extra: Partial<SyncBatch>): SyncBatch => ({ seq: 1, items: [], deletes: [], scenes: [], shapes: null, starter: [], ...extra });
const item = (id: string, value: Partial<SyncItem["value"]> = {}, spaceId = "s1"): SyncItem => ({
  id, spaceId, changedAt: 70, updatedAt: 60, value: { kind: "canvas", name: `${id}!`, order: "a5", createdAt: 1, ...value } as SyncItem["value"],
});
const apply = (l: Library, b: Partial<SyncBatch>, now = l) => applyBatch(now, l, batch(b));
const find = (l: Library, id: string) => l.nodes.find((n) => n.id === id);

describe("applyBatch", () => {
  it("adds and updates items with their own times", () => {
    const { library } = apply(lib([node("a"), node("f", { kind: "folder", collapsed: true })]), {
      items: [item("a"), item("new", { parentId: "f" }), item("f", { kind: "folder" })],
    });
    expect(find(library, "a")).toMatchObject({ name: "a!", changedAt: 70, updatedAt: 60, parentId: null });
    expect(find(library, "new")).toMatchObject({ parentId: "f" });
    expect(find(library, "f")!.collapsed).toBe(true);
  });

  it("clears a pin or archive date that was taken off elsewhere", () => {
    const { library } = apply(lib([node("a", { pinned: true, archivedAt: 5 })]), { items: [item("a")] });
    expect(find(library, "a")!.pinned).toBeUndefined();
    expect(find(library, "a")!.archivedAt).toBeUndefined();
  });

  it("leaves alone what was changed here in the meantime", () => {
    const asked = lib([node("a"), node("b"), node("c")]);
    const now = lib([node("a", { name: "mine", changedAt: 80 }), node("b", { changedAt: 80 })], { deleted: { c: 80 } });
    const out = apply(asked, { items: [item("a"), item("c")], deletes: ["b"] }, now);
    expect(out.skipped.sort()).toEqual(["a", "b", "c"]);
    expect(find(out.library, "a")!.name).toBe("mine");
    expect(find(out.library, "b")).toBeDefined();
    expect(find(out.library, "c")).toBeUndefined();
    expect(out.library.deleted).toEqual({ c: 80 });
  });

  it("keeps both versions of a canvas edited on two Macs", () => {
    const { library, copies } = apply(lib([node("a", { updatedAt: 40, pinned: true }), node("b", { order: "a1" })]), {
      scenes: [{ id: "a", updatedAt: 90, copyId: "a-x" }],
    });
    expect(copies).toEqual([{ id: "a-x", name: "a (copy)" }]);
    expect(find(library, "a")!.updatedAt).toBe(90);
    const copy = find(library, "a-x")!;
    expect(copy).toMatchObject({ updatedAt: 40, pinned: undefined });
    expect(copy.order > "a0" && copy.order < "a1").toBe(true);
  });

  it("moves on from a deleted canvas and forgets deletions that were undone", () => {
    const { library } = apply(lib([node("a"), node("b")], { deleted: { c: 5 } }), { deletes: ["a"], items: [item("c")] });
    expect(library.lastCanvasBySpace.s1).toBe("b");
    expect(library.deleted).toEqual({});
  });

  it("follows the open canvas to another space", () => {
    const { library } = apply(lib([node("a"), node("b")], { spaces: [space("s1"), space("s2", "a1")] }), {
      items: [item("a", {}, "s2")],
    });
    expect(library.activeSpaceId).toBe("s2");
    expect(library.lastCanvasBySpace).toEqual({ s1: "b", s2: "a" });
  });

  it("replaces the first-launch library only while it is untouched", () => {
    const first = lib([node("a")]);
    const arriving = { items: [item("s9", { kind: "space" }, "s9"), item("z", {}, "s9")], starter: ["s1", "a"] };
    const out = apply(first, arriving).library;
    expect([out.spaces.map((s) => s.id), out.nodes.map((n) => n.id), out.activeSpaceId]).toEqual([["s9"], ["z"], "s9"]);
    const used = lib([node("a", { name: "Plan", changedAt: 80 })]);
    expect(apply(first, arriving, used).library.nodes.map((n) => n.id)).toEqual(["a", "z"]);
  });
});

describe("planCopy", () => {
  const plan = { place: "iCloud Drive", path: "/Users/me/CloudDocs/Excalispace", folder: { spaces: 1, canvases: 2 }, here: { spaces: 2, canvases: 1 }, starter: false };
  it("says what will happen to both libraries", () => {
    expect(planCopy(plan).body).toBe(
      "iCloud Drive has 1 space and 2 canvases, and this Mac has 2 spaces and 1 canvas. They will be combined on all your Macs. Nothing is removed.",
    );
    expect(planCopy({ ...plan, folder: { spaces: 0, canvases: 0 } }).body).toContain("will be copied to iCloud Drive › Excalispace");
    expect(planCopy({ ...plan, starter: true }).body).toContain("makes way");
  });
});
