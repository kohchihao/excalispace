import { describe, expect, it } from "vitest";
import capability from "../../src-tauri/capabilities/default.json";

describe("main window capability", () => {
  // onCloseRequested (App.tsx) ends by calling destroy() from the web view.
  // Without this permission the call is refused and the close button does nothing.
  it("lets the window close after saving", () => {
    expect(capability.permissions).toContain("core:window:allow-destroy");
  });
});
