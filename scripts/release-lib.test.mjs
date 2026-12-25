import { describe, expect, it } from "vitest";
import { appVersion, combineNotes, parseArgs, previousTag } from "./release-lib.mjs";

describe("parseArgs", () => {
  it("reads the tag and --notes in any order", () => {
    expect(parseArgs(["v0.1.0-alpha.3"])).toEqual({ tag: "v0.1.0-alpha.3", notesOnly: false, prerelease: true });
    expect(parseArgs(["--notes", "v1.0.0"])).toEqual({ tag: "v1.0.0", notesOnly: true, prerelease: false });
  });

  it.each([[[]], [["0.1.0"]], [["v1"]], [["v1.0.0", "v1.0.1"]], [["v1.0.0", "--note"]]])("rejects %j", (args) => {
    expect(() => parseArgs(args)).toThrow();
  });
});

describe("appVersion", () => {
  it("accepts the tag's version with or without its suffix", () => {
    expect(appVersion("v0.1.0-alpha.3", { a: "0.1.0", b: "0.1.0" })).toBe("0.1.0");
    expect(appVersion("v0.1.0-alpha.3", { a: "0.1.0-alpha.3" })).toBe("0.1.0-alpha.3");
  });

  it("rejects files that disagree with each other or with the tag", () => {
    expect(() => appVersion("v0.2.0", { a: "0.2.0", b: "0.1.0" })).toThrow("differs");
    expect(() => appVersion("v0.2.0", { a: "0.1.0" })).toThrow("doesn't fit");
  });
});

describe("previousTag", () => {
  it("is the newest published release, never a draft", () => {
    const releases = [
      { tag_name: "v3", draft: true, published_at: null },
      { tag_name: "v1", draft: false, published_at: "2026-12-01T00:00:00Z" },
      { tag_name: "v2", draft: false, published_at: "2026-12-12T00:00:00Z" },
    ];
    expect(previousTag(releases)).toBe("v2");
    expect(previousTag([])).toBeUndefined();
  });
});

describe("combineNotes", () => {
  it("puts the changes after the intro and before the first heading", () => {
    expect(combineNotes("Intro.\n\n## Install\n\nSteps\n\n## More\n", "## What's Changed\n* A\n")).toBe(
      "Intro.\n\n## What's Changed\n* A\n\n## Install\n\nSteps\n\n## More\n",
    );
  });

  it("puts them last when there is no heading", () => {
    expect(combineNotes("Intro.", "Changes")).toBe("Intro.\n\nChanges\n");
  });
});
