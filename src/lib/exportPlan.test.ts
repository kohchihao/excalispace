import { describe, expect, it } from "vitest";
import { exportPlan, exportSummary, safeName } from "./exportPlan";
import type { Library, LibraryNode } from "./types";

const node = (p: Partial<LibraryNode> & Pick<LibraryNode, "id" | "kind" | "name">): LibraryNode => ({
  spaceId: "s1",
  parentId: null,
  order: "a0",
  createdAt: 1,
  updatedAt: 1,
  ...p,
});

describe("safeName", () => {
  it("removes characters that can't be in a file name", () => {
    expect(safeName("a/b: c?")).toBe("a-b- c-");
    expect(safeName("  ..hidden. ")).toBe("hidden");
    expect(safeName("")).toBe("Untitled");
  });
});

describe("exportPlan", () => {
  it("nests canvases under space and folders, archived ones under Archive", () => {
    const library: Library = {
      version: 1,
      spaces: [{ id: "s1", name: "Work", icon: "W", color: "#000", order: "a0" }],
      nodes: [
        node({ id: "f1", kind: "folder", name: "Clients" }),
        node({ id: "c1", kind: "canvas", name: "Acme", parentId: "f1" }),
        node({ id: "c2", kind: "canvas", name: "acme", parentId: "f1", createdAt: 2 }),
        node({ id: "c3", kind: "canvas", name: "Old", archivedAt: 5, createdAt: 3 }),
      ],
      activeSpaceId: "s1",
      lastCanvasBySpace: {},
    };
    expect(exportPlan(library)).toEqual([
      { id: "c1", path: ["Work", "Clients", "Acme.excalidraw"] },
      { id: "c2", path: ["Work", "Clients", "acme (2).excalidraw"] },
      { id: "c3", path: ["Work", "Archive", "Old.excalidraw"] },
    ]);
  });
});

describe("exportSummary", () => {
  it("tells empty canvases from drawings that haven't arrived", () => {
    expect(exportSummary({ exported: 1, empty: 0 }, 0, "")).toBe("Exported 1 canvas.");
    expect(exportSummary({ exported: 2, empty: 1 }, 0, "")).toBe("Exported 2 canvases (1 empty canvas left out).");
    expect(exportSummary({ exported: 12, empty: 41 }, 40, "iCloud Drive")).toBe(
      "Exported 12 canvases (1 empty canvas left out). 40 drawings are still on the way from iCloud Drive and not in this export.",
    );
  });
});
