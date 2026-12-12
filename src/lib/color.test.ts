import { describe, expect, it } from "vitest";
import { inkFor, luminance } from "./color";

describe("inkFor", () => {
  it("puts white on dark and saturated colours", () => {
    expect(inkFor("#6e56cf")).toBe("#ffffff");
    expect(inkFor("#e5484d")).toBe("#ffffff");
    expect(inkFor("#5b8def")).toBe("#ffffff");
  });
  it("puts dark text on light colours", () => {
    expect(inkFor("#d9a520")).toBe("#1d1d22");
    expect(inkFor("#ffffff")).toBe("#1d1d22");
  });
  it("treats junk as black", () => {
    expect(luminance("nope")).toBe(0);
  });
});
