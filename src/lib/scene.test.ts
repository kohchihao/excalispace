import { describe, expect, it } from "vitest";
import { repairScene, sceneWords } from "./scene";

describe("repairScene", () => {
  it("keeps valid order keys", () => {
    const s = repairScene({ elements: [{ index: "a0" }, { index: "a1" }] });
    expect(s.elements!.map((e) => e.index)).toEqual(["a0", "a1"]);
  });
  it("drops every key when one is malformed", () => {
    const s = repairScene({ elements: [{ index: "a0" }, { index: "b0" }] });
    expect(s.elements!.every((e) => !("index" in e))).toBe(true);
  });
  it("fills in missing appState and files", () => {
    expect(repairScene({ elements: [] })).toMatchObject({ appState: {}, files: {} });
  });
});

describe("sceneWords", () => {
  it("reads live text and frame names", () => {
    const json = JSON.stringify({
      elements: [
        { type: "text", text: "a\nb", originalText: "Payment\nretries" },
        { type: "text", text: "gone", isDeleted: true },
        { type: "frame", name: "Checkout flow" },
        { type: "rectangle" },
      ],
    });
    expect(sceneWords(json)).toEqual(["Payment retries", "Checkout flow"]);
    expect(sceneWords("nope")).toEqual([]);
  });
});
