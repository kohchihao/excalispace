import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import type { Id, LibraryNode } from "./types";

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Two Macs can give two items the same key while apart; ids then decide, the same way on both. */
const byOrder = (a: { id: string; order: string }, b: { id: string; order: string }) =>
  compare(a.order, b.order) || compare(a.id, b.id);

export function sortByOrder<T extends { id: string; order: string }>(items: T[]): T[] {
  return [...items].sort(byOrder);
}

/** Live (not archived) children of a folder, or of the space root when parentId is null. */
export function childrenOf(nodes: LibraryNode[], spaceId: Id, parentId: Id | null): LibraryNode[] {
  return sortByOrder(
    nodes.filter((n) => n.spaceId === spaceId && n.parentId === parentId && !n.archivedAt),
  ).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "folder" ? -1 : 1));
}

/**
 * Order keys for one new item at `index` among sorted `siblings`. Siblings
 * after it that share the key before it (two Macs picked the same one while
 * apart) leave no room, so they get new keys too, listed in `moved`.
 */
function makeRoom(siblings: { id: string; order: string }[], index: number): { order: string; moved: Map<Id, string> } {
  const before = siblings[index - 1]?.order ?? null;
  const rest = siblings.slice(index);
  const next = rest.findIndex((s) => before === null || s.order > before);
  const tied = rest.slice(0, next < 0 ? rest.length : next);
  const keys = generateNKeysBetween(before, next < 0 ? null : rest[next].order, tied.length + 1);
  return { order: keys[0], moved: new Map(tied.map((s, i) => [s.id, keys[i + 1]])) };
}

/** An order key at `index` among sorted `siblings`; lands after any that share the key before it. */
function orderAt(siblings: { id: string; order: string }[], index: number): string {
  const before = siblings[index - 1]?.order ?? null;
  const after = siblings.slice(index).find((s) => before === null || s.order > before);
  return generateKeyBetween(before, after?.order ?? null);
}

/** Order key that places a new item after its last sibling. */
export function orderAfterLast(siblings: { id: string; order: string }[]): string {
  const last = sortByOrder(siblings).at(-1);
  return generateKeyBetween(last?.order ?? null, null);
}

/** Order key that places a new item before its first sibling (newest on top). */
export function orderBeforeFirst(siblings: { id: string; order: string }[]): string {
  const first = sortByOrder(siblings)[0];
  return generateKeyBetween(null, first?.order ?? null);
}

/**
 * Where a new canvas or folder goes. `focusedFolderId` is the folder last
 * clicked in the sidebar (null = the space root, undefined = nothing clicked);
 * it wins if it's still a live folder in this space. Otherwise the new item
 * goes beside the open canvas.
 */
export function parentForNewItem(
  nodes: LibraryNode[],
  spaceId: Id,
  focusedFolderId: Id | null | undefined,
  openCanvasId: Id | undefined,
): Id | null {
  if (focusedFolderId === null) return null;
  if (focusedFolderId !== undefined) {
    const folder = nodes.find((n) => n.id === focusedFolderId);
    if (folder && folder.kind === "folder" && folder.spaceId === spaceId && !isHidden(nodes, folder.id)) return folder.id;
  }
  return nodes.find((n) => n.id === openCanvasId)?.parentId ?? null;
}

/** The node and everything inside it. */
/** True when deleting `id` (with what's inside it) removes the canvas that is open. */
export function deletesOpenCanvas(nodes: LibraryNode[], openCanvasId: Id | undefined, id: Id): boolean {
  if (!openCanvasId) return false;
  return descendantsOf(nodes, id).some((n) => n.id === openCanvasId);
}

export function descendantsOf(nodes: LibraryNode[], id: Id): LibraryNode[] {
  const out: LibraryNode[] = [];
  const walk = (parentId: Id) => {
    for (const n of nodes) {
      if (n.parentId === parentId) {
        out.push(n);
        if (n.kind === "folder") walk(n.id);
      }
    }
  };
  const self = nodes.find((n) => n.id === id);
  if (self) out.push(self);
  walk(id);
  return out;
}

/** Folders from the space root down to (not including) the node. */
export function ancestorsOf(nodes: LibraryNode[], id: Id): LibraryNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: LibraryNode[] = [];
  let cur = byId.get(id)?.parentId ?? null;
  while (cur) {
    const n = byId.get(cur);
    if (!n) break;
    out.unshift(n);
    cur = n.parentId;
  }
  return out;
}

/** Canvases of a space in sidebar order (depth first), ignoring collapsed state. */
export function canvasesInOrder(nodes: LibraryNode[], spaceId: Id): LibraryNode[] {
  const out: LibraryNode[] = [];
  const walk = (parentId: Id | null) => {
    for (const n of childrenOf(nodes, spaceId, parentId)) {
      if (n.kind === "canvas") out.push(n);
      else walk(n.id);
    }
  };
  walk(null);
  return out;
}

/** Where a dragged or moved node should land. */
export interface DropTarget {
  spaceId: Id;
  parentId: Id | null;
  /** Place before this sibling; undefined = at the end. */
  beforeId?: Id;
}

/** True when `candidateId` is `id` itself or somewhere inside it. */
export function isInside(nodes: LibraryNode[], candidateId: Id | null, id: Id): boolean {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let cur = candidateId;
  while (cur) {
    if (cur === id) return true;
    cur = byId.get(cur)?.parentId ?? null;
  }
  return false;
}

/**
 * Move a node (and everything inside it) to a new place. Returns the same
 * array when the move isn't allowed (into itself or its own subfolder).
 * Order keys are only computed among siblings of the same kind, because the
 * sidebar always lists folders before canvases.
 */
export function placeNode(nodes: LibraryNode[], id: Id, target: DropTarget): LibraryNode[] {
  const node = nodes.find((n) => n.id === id);
  if (!node || target.beforeId === id) return nodes;
  if (target.parentId && isInside(nodes, target.parentId, id)) return nodes;
  const parent = target.parentId ? nodes.find((n) => n.id === target.parentId) : null;
  if (target.parentId && (!parent || parent.kind !== "folder" || parent.spaceId !== target.spaceId)) return nodes;

  const siblings = sortByOrder(
    nodes.filter(
      (n) =>
        n.spaceId === target.spaceId &&
        n.parentId === target.parentId &&
        n.kind === node.kind &&
        !n.archivedAt &&
        n.id !== id,
    ),
  );
  let index = siblings.length;
  if (target.beforeId) {
    const at = siblings.findIndex((s) => s.id === target.beforeId);
    if (at >= 0) index = at;
    else {
      // Dropped before an item of the other kind: canvases go first among canvases, folders last among folders.
      const before = nodes.find((n) => n.id === target.beforeId);
      if (before && before.kind !== node.kind) index = node.kind === "canvas" ? 0 : siblings.length;
    }
  }
  const { order, moved } = makeRoom(siblings, index);

  const moving = new Set(descendantsOf(nodes, id).map((n) => n.id));
  const now = Date.now();
  return nodes.map((n) => {
    if (n.id === id) return { ...n, spaceId: target.spaceId, parentId: target.parentId, order, updatedAt: now };
    if (moving.has(n.id) && n.spaceId !== target.spaceId) return { ...n, spaceId: target.spaceId };
    if (moved.has(n.id)) return { ...n, order: moved.get(n.id)! };
    return n;
  });
}

/** Archived nodes of a space with no archived folder above them (the top of each archived branch). */
export function archivedRoots(nodes: LibraryNode[], spaceId: Id): LibraryNode[] {
  return nodes
    .filter((n) => n.spaceId === spaceId && n.archivedAt && !(n.parentId && isHidden(nodes, n.parentId)))
    .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0));
}

/** True when the node or one of its folders is archived. */
export function isHidden(nodes: LibraryNode[], id: Id): boolean {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let cur: Id | null = id;
  while (cur) {
    const n = byId.get(cur);
    if (!n) return true;
    if (n.archivedAt) return true;
    cur = n.parentId;
  }
  return false;
}

/** Where on a row the pointer is: the top or bottom edge, or the middle of a folder. */
export type DropZone = "before" | "after" | "into";

export function zoneFor(kind: LibraryNode["kind"], fraction: number): DropZone {
  if (kind === "folder") return fraction < 0.25 ? "before" : fraction > 0.75 ? "after" : "into";
  return fraction < 0.5 ? "before" : "after";
}

/**
 * Turn "dragging X over row Y, zone Z" into a placement. Returns null when the
 * drop makes no sense (onto itself or into its own subtree).
 */
export function dropTargetFor(nodes: LibraryNode[], dragId: Id, overId: Id, zone: DropZone): DropTarget | null {
  const drag = nodes.find((n) => n.id === dragId);
  const over = nodes.find((n) => n.id === overId);
  if (!drag || !over || dragId === overId || isInside(nodes, overId, dragId)) return null;
  if (zone === "into") {
    if (over.kind !== "folder") return null;
    return { spaceId: over.spaceId, parentId: over.id };
  }
  const target = { spaceId: over.spaceId, parentId: over.parentId };
  if (zone === "before") return { ...target, beforeId: over.id };
  // "after": before the next sibling of the same kind, or at the end.
  const siblings = childrenOf(nodes, over.spaceId, over.parentId).filter((n) => n.id !== dragId);
  if (over.kind === drag.kind) {
    const i = siblings.findIndex((n) => n.id === over.id);
    const next = siblings[i + 1];
    return { ...target, beforeId: next?.kind === drag.kind ? next.id : undefined };
  }
  // A canvas after a folder goes first among canvases; a folder after a canvas goes last among folders.
  const firstCanvas = siblings.find((n) => n.kind === "canvas");
  return drag.kind === "canvas" ? { ...target, beforeId: firstCanvas?.id } : target;
}

/**
 * Loose match for the jump bar: every query character must appear in order.
 * Higher is better; null means no match. Word starts and runs score extra.
 */
export function fuzzyScore(text: string, query: string): number | null {
  const t = text.toLowerCase();
  const q = query.toLowerCase().replace(/\s+/g, "");
  if (!q) return 0;
  let score = 0;
  let from = 0;
  let prev = -2;
  for (const ch of q) {
    const i = t.indexOf(ch, from);
    if (i < 0) return null;
    if (i === prev + 1) score += 3;
    if (i === 0 || /[\s\-_/.]/.test(t[i - 1])) score += 5;
    score -= Math.min(i - from, 5) * 0.2;
    prev = i;
    from = i + 1;
  }
  if (t.startsWith(q)) score += 10;
  return score - t.length * 0.01;
}

/** Order key just after `id` among its siblings of the same kind (for a duplicate). */
export function orderAfter(nodes: LibraryNode[], id: Id): string {
  const node = nodes.find((n) => n.id === id);
  if (!node) return generateKeyBetween(null, null);
  const siblings = childrenOf(nodes, node.spaceId, node.parentId).filter((n) => n.kind === node.kind);
  const at = siblings.findIndex((n) => n.id === id);
  return orderAt(siblings, at + 1);
}

/** "Plan" → "Plan copy", then "Plan copy 2", … skipping names already taken. */
export function copyName(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = `${name} copy`;
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}

/**
 * New order keys that move one item a step left (-1) or right (1) in its list,
 * or null at the end. Neighbours that shared a key may get new ones too.
 */
export function stepOrder<T extends { id: string; order: string }>(items: T[], id: string, direction: 1 | -1): Map<Id, string> | null {
  const list = sortByOrder(items);
  const at = list.findIndex((x) => x.id === id);
  if (at < 0) return null;
  const others = list.filter((x) => x.id !== id);
  const target = at + direction;
  if (target < 0 || target >= list.length) return null;
  // Slot between others[target - 1] and others[target].
  const { order, moved } = makeRoom(others, target);
  return moved.set(id, order);
}
