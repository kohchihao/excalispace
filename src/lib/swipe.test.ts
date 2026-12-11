import { describe, expect, it } from "vitest";
import { createSwipeTracker } from "./swipe";

describe("createSwipeTracker", () => {
  it("fires once per gesture after the threshold", () => {
    const swipe = createSwipeTracker({ threshold: 50, quietMs: 100 });
    expect(swipe(30, 0, 0)).toBe(0);
    expect(swipe(30, 0, 10)).toBe(1);
    expect(swipe(30, 0, 20)).toBe(0); // momentum in the same gesture
    expect(swipe(-60, 0, 500)).toBe(-1); // a new gesture after a pause
  });

  it("ignores mostly vertical scrolling", () => {
    const swipe = createSwipeTracker({ threshold: 50 });
    expect(swipe(40, 80, 0)).toBe(0);
    expect(swipe(40, 80, 10)).toBe(0);
  });
});
