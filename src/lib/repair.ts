import { newId, SPACE_COLORS } from "./ids";
import { canvasesInOrder, isHidden, sortByOrder } from "./tree";
import type { Id, Library, LibraryNode, Space } from "./types";

export const newSpace = (name: string): Space => ({
  id: newId(),
  name,
  icon: name[0].toUpperCase(),
  color: SPACE_COLORS[0],
  order: "a0",
});

/**
 * Make a library safe to show after changes from another Mac arrived. Each
 * change was fine where it was made, but together they can leave:
 *
 * - a loop of folders (A moved into B here, B into A there), which the tree
 *   functions would walk forever: the lowest id goes to the top level
 * - a parent that was deleted, or isn't a folder: the item goes to the top level
 * - a space that doesn't exist: the item goes to the first space
 * - an item in another space than its folder: it follows the folder
 *
 * Both Macs reach the same result from the same items. Returns the same object
 * when there is nothing to fix.
 */
export function repairLibrary(lib: Library): Library {
  const spaces = lib.spaces.length > 0 ? lib.spaces : [newSpace("Personal")];
  const byId = new Map(lib.nodes.map((n) => [n.id, n]));
  const parentOf = new Map<Id, Id | null>();
  for (const n of lib.nodes) {
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    parentOf.set(n.id, parent?.kind === "folder" ? parent.id : null);
  }

  // Walk up from every node once; meeting this walk's own trail again is a loop.
  const done = new Set<Id>();
  for (const n of lib.nodes) {
    const trail: Id[] = [];
    let cur: Id | null = n.id;
    while (cur && !done.has(cur) && !trail.includes(cur)) {
      trail.push(cur);
      cur = parentOf.get(cur) ?? null;
    }
    if (cur && !done.has(cur)) {
      const loop = trail.slice(trail.indexOf(cur));
      parentOf.set(loop.reduce((a, b) => (a < b ? a : b)), null);
    }
    trail.forEach((id) => done.add(id));
  }

  const spaceIds = new Set(spaces.map((s) => s.id));
  const firstSpace = sortByOrder(spaces)[0].id;
  const spaceOf = new Map<Id, Id>();
  const findSpace = (n: LibraryNode): Id => {
    const known = spaceOf.get(n.id);
    if (known) return known;
    const parentId = parentOf.get(n.id);
    const id = parentId ? findSpace(byId.get(parentId)!) : spaceIds.has(n.spaceId) ? n.spaceId : firstSpace;
    spaceOf.set(n.id, id);
    return id;
  };

  let changed = spaces !== lib.spaces;
  const nodes = lib.nodes.map((n) => {
    const parentId = parentOf.get(n.id) ?? null;
    const spaceId = findSpace(n);
    if (parentId === n.parentId && spaceId === n.spaceId) return n;
    changed = true;
    return { ...n, parentId, spaceId };
  });
  const activeSpaceId = spaceIds.has(lib.activeSpaceId) ? lib.activeSpaceId : firstSpace;
  if (!changed && activeSpaceId === lib.activeSpaceId) return lib;
  return { ...lib, spaces, nodes, activeSpaceId };
}

/** Point each space at a canvas that still exists and isn't archived. */
export function fixActiveCanvases(lib: Library): Library {
  const lastCanvasBySpace = { ...lib.lastCanvasBySpace };
  for (const space of lib.spaces) {
    const current = lastCanvasBySpace[space.id];
    if (current && lib.nodes.some((n) => n.id === current) && !isHidden(lib.nodes, current)) continue;
    const fallback = canvasesInOrder(lib.nodes, space.id)[0];
    if (fallback) lastCanvasBySpace[space.id] = fallback.id;
    else delete lastCanvasBySpace[space.id];
  }
  return { ...lib, lastCanvasBySpace };
}
