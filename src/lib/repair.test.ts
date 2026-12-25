import { describe, expect, it } from "vitest";
import { repairLibrary } from "./repair";
import type { Library, LibraryNode, Space } from "./types";

const space = (id: string, order = "a0"): Space => ({ id, name: id, icon: "S", color: "#fff", order });
const node = (id: string, parentId: string | null, kind: LibraryNode["kind"] = "canvas", spaceId = "s1"): LibraryNode => ({
  id, kind, parentId, order: "a0", spaceId, name: id, createdAt: 1, updatedAt: 1,
});
const lib = (nodes: LibraryNode[], spaces = [space("s1")]): Library => ({
  version: 1, spaces, nodes, activeSpaceId: spaces[0]?.id ?? "gone", lastCanvasBySpace: {},
});
const places = (l: Library) => Object.fromEntries(l.nodes.map((n) => [n.id, [n.spaceId, n.parentId]]));

describe("repairLibrary", () => {
  it("returns a sound library untouched", () => {
    const sound = lib([node("f", null, "folder"), node("a", "f")]);
    expect(repairLibrary(sound)).toBe(sound);
  });

  it("opens a loop of folders at its lowest id", () => {
    const out = repairLibrary(lib([node("x", "c"), node("c", "b", "folder"), node("b", "c", "folder"), node("me", "me", "folder")]));
    expect(places(out)).toEqual({ x: ["s1", "c"], c: ["s1", "b"], b: ["s1", null], me: ["s1", null] });
  });

  it("brings items without a folder to the top level", () => {
    const out = repairLibrary(lib([node("a", "gone"), node("b", "a")]));
    expect(places(out)).toEqual({ a: ["s1", null], b: ["s1", null] });
  });

  it("puts items in their folder's space, and in the first space when theirs is gone", () => {
    const spaces = [space("s2", "a1"), space("s1", "a0")];
    const out = repairLibrary(lib([node("a", "f", "canvas", "s1"), node("f", null, "folder", "s2"), node("b", null, "canvas", "gone")], spaces));
    expect(places(out)).toEqual({ a: ["s2", "f"], f: ["s2", null], b: ["s1", null] });
  });

  it("always leaves a space", () => {
    const out = repairLibrary(lib([node("a", null)], []));
    expect(out.spaces).toHaveLength(1);
    expect(out.activeSpaceId).toBe(out.spaces[0].id);
    expect(out.nodes[0].spaceId).toBe(out.spaces[0].id);
  });
});
