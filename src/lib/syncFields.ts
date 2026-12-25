import type { Id, Library, LibraryNode, Space } from "./types";

/**
 * The parts of a space, folder or canvas that sync between Macs. The rest
 * (collapsed, updatedAt) belongs to each Mac, or travels with the drawing.
 * Keep in step with `space_value` and `node_value` in src-tauri/src/sync/local.rs.
 */
const spaceFields = (s: Space) => [s.name, s.icon, s.glyph || undefined, s.color, s.order];
const nodeFields = (n: LibraryNode) => [
  n.kind,
  n.name,
  n.parentId,
  // What is inside a folder goes wherever the folder goes.
  n.parentId ? null : n.spaceId,
  n.order,
  n.pinned || undefined,
  n.archivedAt || undefined,
  n.createdAt,
  n.source?.kind,
  n.source?.ref,
];

const same = (a: unknown[], b: unknown[]) => a.every((v, i) => v === b[i]);

function stamp<T extends { id: Id; changedAt?: number }>(before: T[], after: T[], fields: (x: T) => unknown[], now: number): T[] {
  if (before === after) return after;
  const old = new Map(before.map((x) => [x.id, x]));
  return after.map((x) => {
    const was = old.get(x.id);
    if (was === x || (was && same(fields(was), fields(x)))) return x;
    return { ...x, changedAt: now };
  });
}

/**
 * Record what a change to the library did: when each space, folder and canvas
 * last changed, and which were deleted. Every edit goes through here (`update`
 * in store.ts), so no action has to remember to do it.
 */
export function stampChanges(before: Library, after: Library, now: number): Library {
  if (before.spaces === after.spaces && before.nodes === after.nodes) return after;
  const spaces = stamp(before.spaces, after.spaces, spaceFields, now);
  const nodes = stamp(before.nodes, after.nodes, nodeFields, now);
  const here = new Set([...spaces, ...nodes].map((x) => x.id));
  const gone = [...before.spaces, ...before.nodes].filter((x) => !here.has(x.id));
  const back = Object.keys(after.deleted ?? {}).some((id) => here.has(id));
  if (gone.length === 0 && !back) return { ...after, spaces, nodes };
  const deleted = Object.fromEntries(Object.entries(after.deleted ?? {}).filter(([id]) => !here.has(id)));
  for (const x of gone) deleted[x.id] = now;
  return { ...after, spaces, nodes, deleted };
}
