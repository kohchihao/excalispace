import { describe, expect, it } from "vitest";
import { isLayoutTransition, layoutFor } from "./layout";

describe("layoutFor", () => {
  it("shows everything normally", () => {
    expect(layoutFor(false, false)).toEqual({ sidebarOpen: true, headerShown: true });
  });
  it("hiding the sidebar keeps the header", () => {
    expect(layoutFor(true, false)).toEqual({ sidebarOpen: false, headerShown: true });
  });
  it("focus mode closes both, whatever the sidebar setting", () => {
    expect(layoutFor(false, true)).toEqual({ sidebarOpen: false, headerShown: false });
    expect(layoutFor(true, true)).toEqual({ sidebarOpen: false, headerShown: false });
  });
});

describe("isLayoutTransition", () => {
  it("counts size and margin changes on the layout boxes", () => {
    expect(isLayoutTransition("width", "sidebar-shell closed")).toBe(true);
    expect(isLayoutTransition("margin-left", "main")).toBe(true);
    expect(isLayoutTransition("height", "header-shell")).toBe(true);
  });
  it("ignores other properties and other elements", () => {
    expect(isLayoutTransition("opacity", "sidebar-shell")).toBe(false);
    expect(isLayoutTransition("width", "chip")).toBe(false);
    expect(isLayoutTransition("width", "maintenance")).toBe(false);
  });
});
