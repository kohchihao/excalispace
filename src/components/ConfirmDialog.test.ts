import { describe, expect, it } from "vitest";
import { layoutButtons, type AlertButton } from "./ConfirmDialog";

const b = (label: string, extra: Partial<AlertButton> = {}): AlertButton => ({ label, onSelect: () => {}, ...extra });
const labels = (xs: AlertButton[]) => xs.map((x) => x.label);

describe("layoutButtons", () => {
  it("puts Delete alone on the left when there are three buttons", () => {
    const { left, right } = layoutButtons([
      b("Move to Archive", { isDefault: true }),
      b("Delete", { destructive: true }),
      b("Cancel", { isCancel: true }),
    ]);
    expect(labels(left)).toEqual(["Delete"]);
    expect(labels(right)).toEqual(["Cancel", "Move to Archive"]);
  });
  it("keeps two buttons together on the right, the default last", () => {
    const { left, right } = layoutButtons([
      b("Delete Space", { destructive: true }),
      b("Cancel", { isCancel: true, isDefault: true }),
    ]);
    expect(left).toEqual([]);
    expect(labels(right)).toEqual(["Delete Space", "Cancel"]);
  });
});
