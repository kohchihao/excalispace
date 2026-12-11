import { describe, expect, it } from "vitest";
import { AFTER_TOGGLE, chromeVars, TOGGLE_GAP, TOGGLE_SIZE } from "./windowChrome";

describe("chromeVars", () => {
  it("puts the button right after the green light, centred on its row", () => {
    expect(chromeVars({ centerY: 20, right: 70 })).toEqual({
      "--chrome-center": "20px",
      "--toggle-left": `${70 + TOGGLE_GAP}px`,
      "--chrome-reserve": `${70 + TOGGLE_GAP + TOGGLE_SIZE + AFTER_TOGGLE}px`,
    });
  });
  it("rounds to whole pixels", () => {
    expect(chromeVars({ centerY: 19.6, right: 69.5 })["--chrome-center"]).toBe("20px");
    expect(chromeVars({ centerY: 19.6, right: 69.5 })["--toggle-left"]).toBe(`${Math.round(69.5 + TOGGLE_GAP)}px`);
  });
  it("moves to the corner in full screen, where there are no lights", () => {
    expect(chromeVars(null)["--toggle-left"]).toBe("12px");
  });
});
