import { describe, expect, it } from "vitest";
import { parseThemeChoice, resolveTheme, themeChoiceForCommand } from "./theme";

describe("theme", () => {
  it("defaults to following the system for missing or unknown values", () => {
    expect(parseThemeChoice(null)).toBe("system");
    expect(parseThemeChoice("purple")).toBe("system");
    expect(parseThemeChoice("dark")).toBe("dark");
    expect(parseThemeChoice("light")).toBe("light");
  });

  it("only follows the system appearance when set to system", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("reads the choice from View › Theme command ids", () => {
    expect(themeChoiceForCommand("theme-dark")).toBe("dark");
    expect(themeChoiceForCommand("theme-system")).toBe("system");
    expect(themeChoiceForCommand("theme-blue")).toBeNull();
    expect(themeChoiceForCommand("toggle-grid")).toBeNull();
  });
});
