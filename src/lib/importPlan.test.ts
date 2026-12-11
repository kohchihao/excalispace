import { describe, expect, it } from "vitest";
import { importedRefs, planImport, type ImportItem, type ImportSource } from "./importPlan";
import { childrenOf } from "./tree";
import type { Library } from "./types";

let n = 0;
const id = () => `id${++n}`;

const lib = (): Library => ({
  version: 1,
  spaces: [{ id: "s1", name: "Personal", icon: "P", color: "#000", order: "a0" }],
  nodes: [
    { id: "w", spaceId: "s1", parentId: null, kind: "folder", name: "Work", order: "a0", createdAt: 0, updatedAt: 0 },
  ],
  activeSpaceId: "s1",
  lastCanvasBySpace: {},
});

const item = (name: string, folders: string[] = [], ref = name): ImportItem => ({
  ref, name, folders, createdAt: 1, updatedAt: 2,
});

describe("planImport", () => {
  const files: ImportSource = {
    kind: "file",
    title: "Drawings",
    items: [item("b", ["Work", "Clients"]), item("a", ["Work"]), item("top")],
  };

  it("makes a new space with the folder tree", () => {
    const plan = planImport(lib(), files, files.items, { target: { kind: "new", name: "Drawings" } }, id);
    const space = plan.library.spaces.find((s) => s.name === "Drawings")!;
    expect(space.icon).toBe("D");
    const nodes = [...plan.library.nodes, ...plan.canvases.map((c) => c.node)];
    const work = childrenOf(nodes, space.id, null).find((x) => x.name === "Work")!;
    expect(childrenOf(nodes, space.id, work.id).map((x) => x.name)).toEqual(["Clients", "a"]);
    expect(plan.canvases.map((c) => c.node.source)).toContainEqual({ kind: "file", ref: "top" });
    // Canvases aren't in the library until their file is written.
    expect(plan.library.nodes.some((x) => x.kind === "canvas")).toBe(false);
  });

  it("reuses an existing folder with the same name", () => {
    const plan = planImport(lib(), files, files.items, { target: { kind: "existing", spaceId: "s1" } }, id);
    expect(plan.library.nodes.filter((x) => x.name === "Work")).toHaveLength(1);
    expect(plan.canvases.find((c) => c.item.name === "a")!.node.parentId).toBe("w");
    expect(plan.library.spaces).toHaveLength(1);
  });

  it("can put each Excalidraw+ collection in its own space", () => {
    const plus: ImportSource = {
      kind: "excalidraw-plus",
      title: "Excalidraw+",
      items: [item("x", ["Design"]), item("y", ["Design"]), item("z", ["Infra"])],
    };
    const plan = planImport(lib(), plus, plus.items, { target: { kind: "new", name: "" }, collectionsAsSpaces: true }, id);
    expect(plan.library.spaces.map((s) => s.name)).toEqual(["Personal", "Design", "Infra"]);
    expect(plan.canvases.every((c) => c.node.parentId === null)).toBe(true);
  });

  it("knows which refs were imported before", () => {
    const l = lib();
    l.nodes.push({
      id: "c", spaceId: "s1", parentId: null, kind: "canvas", name: "c", order: "a0", createdAt: 0, updatedAt: 0,
      source: { kind: "excalidraw-plus", ref: "scene1" },
    });
    expect([...importedRefs(l, "excalidraw-plus")]).toEqual(["scene1"]);
    expect(importedRefs(l, "file").size).toBe(0);
  });
});
