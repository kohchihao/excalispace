import type { SyncPlan } from "./sync";

/** "iCloud Drive › Excalispace": easier to read than the path. */
export function folderLabel({ place, path }: { place: string; path: string }): string {
  const name = path.split(/[\\/]/).pop() || path;
  return name === place ? name : `${place} › ${name}`;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : one === "canvas" ? "es" : "s"}`;
const amount = (c: SyncPlan["here"]) => `${count(c.spaces, "space")} and ${count(c.canvases, "canvas")}`;

/** The question before sync is turned on: what is in the folder, what is here, and what happens to them. */
export function planCopy(plan: SyncPlan): { title: string; body: string; note: string } {
  const allow = "macOS may ask whether Excalispace can use the folder. Choose Allow.";
  const title = `Sync with ${plan.place}?`;
  if (plan.folder.spaces + plan.folder.canvases === 0) {
    return {
      title,
      body: `Your library (${amount(plan.here)}) will be copied to ${folderLabel(plan)}. Turn sync on in Settings on your other Macs to see it there.`,
      note: `A backup of this Mac's library is made first. ${allow}`,
    };
  }
  if (plan.starter) {
    return {
      title,
      body: `${amount(plan.folder)} from your other Macs will appear here. The empty library on this Mac makes way for them.`,
      note: allow,
    };
  }
  return {
    title,
    body: `${plan.place} has ${amount(plan.folder)}, and this Mac has ${amount(plan.here)}. They will be combined on all your Macs. Nothing is removed.`,
    note: `A backup of this Mac's library is made first. ${allow}`,
  };
}
