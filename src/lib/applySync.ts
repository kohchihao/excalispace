import { fixActiveCanvases, repairLibrary } from "./repair";
import { orderAfter } from "./tree";
import type { Id, Library, LibraryNode, Space } from "./types";

/** What arrived from other Macs: `Batch` in src-tauri/src/sync/engine.rs. */
export interface SyncBatch {
  seq: number;
  items: SyncItem[];
  deletes: Id[];
  /** Canvases with a new drawing. `copyId`: it was also edited here, and this canvas now holds that version. */
  scenes: { id: Id; updatedAt: number; copyId: Id | null }[];
  shapes: unknown[] | null;
  /** The untouched library from first launch, which the arriving one replaces. */
  starter: Id[];
}

export interface SyncItem {
  id: Id;
  /** The synced fields (syncFields.ts); `kind` is "space" for a space. */
  value: { kind: "space" | LibraryNode["kind"] } & Record<string, unknown>;
  spaceId: Id;
  changedAt: number;
  updatedAt: number;
}

export interface Applied {
  library: Library;
  /** Items left alone, because they were changed here in the meantime. */
  skipped: Id[];
  /** Canvases edited on both Macs: the copies that hold this Mac's version. */
  copies: { id: Id; name: string }[];
}

/** The name of the copy when a canvas was edited on two Macs. Same as `copy_name` in engine.rs. */
export const conflictName = (name: string) => `${name} (copy)`;

/**
 * Bring a batch into the library. `asked` is the library as it was saved when
 * the batch was asked for; whatever changed since then is newer, and stays.
 */
export function applyBatch(library: Library, asked: Library, batch: SyncBatch): Applied {
  const version = (lib: Library) =>
    new Map([...lib.spaces, ...lib.nodes].map((x) => [x.id, x.changedAt ?? 0] as const));
  const [now, then] = [version(library), version(asked)];
  const changedHere = (id: Id) => now.get(id) !== then.get(id);
  const starter = library.nodes.length + library.spaces.length > batch.starter.length || batch.starter.some(changedHere) ? [] : batch.starter;

  const skipped = [...batch.items.map((i) => i.id), ...batch.deletes].filter(changedHere);
  const items = batch.items.filter((i) => !changedHere(i.id));
  const drop = new Set([...batch.deletes.filter((id) => !changedHere(id)), ...starter, ...items.map((i) => i.id)]);
  const old = new Map(library.nodes.map((n) => [n.id, n]));

  const spaces = library.spaces.filter((s) => !drop.has(s.id));
  let nodes = library.nodes.filter((n) => !drop.has(n.id));
  for (const { id, value, spaceId, changedAt, updatedAt } of items) {
    if (value.kind === "space") {
      const { kind: _kind, ...fields } = value;
      spaces.push({ ...(fields as unknown as Space), id, changedAt });
      continue;
    }
    const before = old.get(id);
    const node = { parentId: null, ...value, id, spaceId, changedAt } as unknown as LibraryNode;
    node.updatedAt = updatedAt || before?.updatedAt || node.createdAt;
    // Whether a folder is open is each Mac's own business.
    if (before?.collapsed !== undefined) node.collapsed = before.collapsed;
    nodes.push(node);
  }

  const drawnAt = new Map(batch.scenes.filter((s) => s.updatedAt).map((s) => [s.id, s.updatedAt]));
  nodes = nodes.map((n) => (drawnAt.has(n.id) ? { ...n, updatedAt: drawnAt.get(n.id)! } : n));

  const copies: Applied["copies"] = [];
  for (const { id, copyId } of batch.scenes) {
    const original = nodes.find((n) => n.id === id) ?? asked.nodes.find((n) => n.id === id);
    if (!copyId || !original || nodes.some((n) => n.id === copyId)) continue;
    const name = conflictName(original.name);
    const updatedAt = asked.nodes.find((n) => n.id === id)?.updatedAt ?? original.updatedAt;
    nodes.push({ ...original, id: copyId, name, order: orderAfter(nodes, id), pinned: undefined, changedAt: Date.now(), updatedAt });
    copies.push({ id: copyId, name });
  }

  const here = new Set([...spaces, ...nodes].map((x) => x.id));
  const deleted = Object.fromEntries(Object.entries(library.deleted ?? {}).filter(([id]) => !here.has(id)));
  const next = followOpenCanvas(library, repairLibrary({ ...library, spaces, nodes, deleted }));
  return { library: fixActiveCanvases(next), skipped, copies };
}

/** If the open canvas moved to another space, go there with it. No space keeps showing a canvas that left. */
function followOpenCanvas(before: Library, lib: Library): Library {
  const spaceOf = new Map(lib.nodes.map((n) => [n.id, n.spaceId]));
  const openId = before.lastCanvasBySpace[before.activeSpaceId];
  const moved = spaceOf.get(openId);
  const activeSpaceId = moved ?? lib.activeSpaceId;
  const known = new Set(lib.spaces.map((s) => s.id));
  const lastCanvasBySpace = Object.fromEntries(
    Object.entries(lib.lastCanvasBySpace).filter(([space, id]) => known.has(space) && spaceOf.get(id) === space),
  );
  if (moved) lastCanvasBySpace[moved] = openId;
  return { ...lib, activeSpaceId, lastCanvasBySpace };
}
