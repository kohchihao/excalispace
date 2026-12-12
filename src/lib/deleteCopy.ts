/**
 * Wording for the delete alert (ConfirmDialog): what is being deleted,
 * what goes with it, and whether Archive is offered as the softer option.
 */
import { descendantsOf } from "./tree";
import type { Library } from "./types";

export type DeleteCopy = {
  title: string;
  body: string;
  /** A second paragraph, shown under the body: what Move to Archive does. */
  note?: string;
  /** Offer "Move to Archive": only for canvases and folders still in the sidebar. */
  canArchive: boolean;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Copy for deleting a space or a node, or null if the id is neither (already gone). */
export function deleteCopy(library: Library, id: string): DeleteCopy | null {
  const space = library.spaces.find((s) => s.id === id);
  if (space) {
    const inSpace = library.nodes.filter((n) => n.spaceId === id);
    const canvases = inSpace.filter((n) => n.kind === "canvas").length;
    const folders = inSpace.length - canvases;
    const parts = [plural(canvases, "canvas", "canvases")];
    if (folders > 0) parts.push(plural(folders, "folder", "folders"));
    return {
      title: `Delete space “${space.name}”?`,
      body:
        inSpace.length === 0
          ? "The space is empty. This can't be undone."
          : `Its ${parts.join(" and ")} ${inSpace.length === 1 ? "is" : "are"} deleted with it, files included. This can't be undone.`,
      canArchive: false,
    };
  }

  const node = library.nodes.find((n) => n.id === id);
  if (!node) return null;
  if (node.archivedAt) {
    return {
      title: `Delete “${node.name}” for good?`,
      body: `It's archived now. Deleting removes ${node.kind === "folder" ? "it and its files" : "its file"} for good. This can't be undone.`,
      canArchive: false,
    };
  }
  const archiveNote = "Move to Archive hides it from the sidebar and keeps the files.";
  if (node.kind === "folder") {
    const inside = descendantsOf(library.nodes, id).length - 1;
    return {
      title: `Delete folder “${node.name}”?`,
      body:
        (inside > 0
          ? `It and the ${plural(inside, "item", "items")} inside are deleted, files included. This can't be undone.`
          : "The folder is empty. This can't be undone."),
      note: inside > 0 ? archiveNote : undefined,
      canArchive: inside > 0,
    };
  }
  return {
    title: `Delete “${node.name}”?`,
    body: "The drawing and its file are deleted. This can't be undone.",
    note: archiveNote,
    canArchive: true,
  };
}
