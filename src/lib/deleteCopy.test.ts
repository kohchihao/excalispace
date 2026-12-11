import { describe, expect, it } from "vitest";
import { deleteCopy } from "./deleteCopy";
import type { Library, LibraryNode } from "./types";

const node = (id: string, kind: LibraryNode["kind"], parentId: string | null, extra: Partial<LibraryNode> = {}): LibraryNode => ({
  id, kind, parentId, order: "a0", spaceId: "s1", name: id, createdAt: 0, updatedAt: 0, ...extra,
});

const lib = (nodes: LibraryNode[]): Library => ({
  version: 1,
  spaces: [
    { id: "s1", name: "Work", icon: "W", color: "#000", order: "a0" },
    { id: "s2", name: "Empty", icon: "E", color: "#000", order: "a1" },
  ],
  nodes,
  activeSpaceId: "s1",
  lastCanvasBySpace: {},
});

const library = lib([
  node("f", "folder", null),
  node("c1", "canvas", "f"),
  node("c2", "canvas", "f"),
  node("empty", "folder", null),
  node("solo", "canvas", null),
  node("old", "canvas", null, { archivedAt: 1 }),
]);

describe("deleteCopy", () => {
  it("names a canvas and offers Archive", () => {
    const c = deleteCopy(library, "solo")!;
    expect(c.title).toBe("Delete “solo”?");
    expect(c.body).toContain("can't be undone");
    expect(c.canArchive).toBe(true);
  });
  it("counts what is inside a folder", () => {
    const c = deleteCopy(library, "f")!;
    expect(c.title).toBe("Delete folder “f”?");
    expect(c.body).toContain("2 items inside");
    expect(c.canArchive).toBe(true);
  });
  it("doesn't offer Archive for an empty folder", () => {
    expect(deleteCopy(library, "empty")!.canArchive).toBe(false);
  });
  it("says an archived canvas goes for good, without Archive", () => {
    const c = deleteCopy(library, "old")!;
    expect(c.title).toBe("Delete “old” for good?");
    expect(c.canArchive).toBe(false);
  });
  it("counts canvases and folders in a space", () => {
    const c = deleteCopy(library, "s1")!;
    expect(c.title).toBe("Delete space “Work”?");
    expect(c.body).toContain("4 canvases and 2 folders");
    expect(deleteCopy(library, "s2")!.body).toContain("empty");
    const one = lib([node("x", "canvas", null, { spaceId: "s2" })]);
    expect(deleteCopy(one, "s2")!.body).toBe("Its 1 canvas is deleted with it, files included. This can't be undone.");
  });
  it("returns null for something already gone", () => {
    expect(deleteCopy(library, "nope")).toBeNull();
  });
});
