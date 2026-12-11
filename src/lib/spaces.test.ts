import { describe, expect, it } from "vitest";
import { SPACE_COLORS } from "./ids";
import { setSpaceColor } from "./spaces";
import type { Library } from "./types";

const lib: Library = {
  version: 1,
  spaces: [
    { id: "a", name: "Personal", icon: "P", color: SPACE_COLORS[0], order: "a0" },
    { id: "b", name: "Work", icon: "W", color: SPACE_COLORS[1], order: "a1" },
  ],
  nodes: [],
  activeSpaceId: "a",
  lastCanvasBySpace: {},
};

describe("setSpaceColor", () => {
  it("changes only the chosen space", () => {
    const next = setSpaceColor(lib, "b", "#E5484D");
    expect(next.spaces.find((s) => s.id === "b")!.color).toBe("#e5484d");
    expect(next.spaces.find((s) => s.id === "a")!.color).toBe(SPACE_COLORS[0]);
    expect(lib.spaces[1].color).toBe(SPACE_COLORS[1]); // not mutated
  });

  it("returns the same library when nothing changes", () => {
    expect(setSpaceColor(lib, "a", SPACE_COLORS[0])).toBe(lib);
    expect(setSpaceColor(lib, "missing", "#e5484d")).toBe(lib);
    expect(setSpaceColor(lib, "a", "red; background: url(x)")).toBe(lib);
  });
});
