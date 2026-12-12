import { describe, expect, it } from "vitest";
import { parsePrefs } from "./prefs";

describe("parsePrefs", () => {
  it("defaults to tint on and dark canvas on", () => {
    expect(parsePrefs(null)).toEqual({ tint: true, darkCanvas: true });
    expect(parsePrefs("not json")).toEqual({ tint: true, darkCanvas: true });
  });
  it("keeps saved switches and ignores junk", () => {
    expect(parsePrefs('{"tint":false,"darkCanvas":"no"}')).toEqual({ tint: false, darkCanvas: true });
  });
});
