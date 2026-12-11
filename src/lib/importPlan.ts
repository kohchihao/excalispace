import { generateKeyBetween } from "fractional-indexing";
import { iconFor, newId, SPACE_COLORS } from "./ids";
import { childrenOf, sortByOrder } from "./tree";
import type { Id, Library, LibraryNode } from "./types";

export type SourceKind = NonNullable<LibraryNode["source"]>["kind"];

export interface ImportItem {
  /** Stable id at the source (file path or Excalidraw+ scene id). Used to skip repeats. */
  ref: string;
  name: string;
  /** Folder names, outermost first. For Excalidraw+ this is the collection. */
  folders: string[];
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
}

export interface ImportSource {
  kind: SourceKind;
  /** Suggested name for a new space. */
  title: string;
  items: ImportItem[];
  /** The scan stopped early because there were too many files. */
  truncated?: boolean;
}

// ---------------------------------------------------------------------------
// Planning (pure, tested)
// ---------------------------------------------------------------------------

export type ImportTarget = { kind: "new"; name: string } | { kind: "existing"; spaceId: Id };

export interface ImportOptions {
  target: ImportTarget;
  /** Excalidraw+ only: put each collection in its own space instead of a folder. */
  collectionsAsSpaces?: boolean;
}

/** Refs already in the library from this kind of source (archived ones count). */
export function importedRefs(lib: Library, kind: SourceKind): Set<string> {
  return new Set(lib.nodes.filter((n) => n.source?.kind === kind).map((n) => n.source!.ref));
}

export interface PlannedCanvas {
  item: ImportItem;
  node: LibraryNode;
}

/**
 * Add the spaces and folders the import needs, and the canvas nodes it will
 * create. Existing folders with the same name in the same place are reused,
 * so importing twice doesn't duplicate folders.
 */
export function planImport(
  lib: Library,
  source: ImportSource,
  items: ImportItem[],
  options: ImportOptions,
  makeId: () => Id = newId,
): { library: Library; canvases: PlannedCanvas[]; firstSpaceId: Id | null } {
  let spaces = [...lib.spaces];
  let nodes = [...lib.nodes];
  const now = Date.now();
  const spaceByName = new Map<string, Id>();

  const addSpace = (name: string): Id => {
    const id = makeId();
    spaces = [
      ...spaces,
      {
        id,
        name,
        icon: iconFor(name),
        color: SPACE_COLORS[spaces.length % SPACE_COLORS.length],
        order: generateKeyBetween(sortByOrder(spaces).at(-1)?.order ?? null, null),
      },
    ];
    return id;
  };

  const spaceFor = (item: ImportItem): { spaceId: Id; folders: string[] } => {
    if (options.collectionsAsSpaces && source.kind === "excalidraw-plus") {
      const name = item.folders[0] ?? "Other";
      let id = spaceByName.get(name);
      if (!id) spaceByName.set(name, (id = addSpace(name)));
      return { spaceId: id, folders: item.folders.slice(1) };
    }
    if (options.target.kind === "existing") return { spaceId: options.target.spaceId, folders: item.folders };
    let id = spaceByName.get("");
    if (!id) spaceByName.set("", (id = addSpace(options.target.name.trim() || source.title)));
    return { spaceId: id, folders: item.folders };
  };

  const appendOrder = (spaceId: Id, parentId: Id | null, kind: LibraryNode["kind"]) => {
    const last = childrenOf(nodes, spaceId, parentId).filter((n) => n.kind === kind).at(-1);
    return generateKeyBetween(last?.order ?? null, null);
  };

  const folderFor = (spaceId: Id, path: string[]): Id | null => {
    let parentId: Id | null = null;
    for (const name of path) {
      const existing = nodes.find(
        (n) => n.kind === "folder" && n.spaceId === spaceId && n.parentId === parentId && !n.archivedAt && n.name === name,
      );
      if (existing) {
        parentId = existing.id;
        continue;
      }
      const folder: LibraryNode = {
        id: makeId(),
        spaceId,
        parentId,
        kind: "folder",
        name,
        order: appendOrder(spaceId, parentId, "folder"),
        createdAt: now,
        updatedAt: now,
        collapsed: true,
      };
      nodes = [...nodes, folder];
      parentId = folder.id;
    }
    return parentId;
  };

  // Folders in path order, then canvases by name, so the sidebar reads like the source.
  const sorted = [...items].sort(
    (a, b) =>
      a.folders.join("/").localeCompare(b.folders.join("/")) ||
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
  );

  const canvases: PlannedCanvas[] = [];
  let firstSpaceId: Id | null = null;
  for (const item of sorted) {
    const { spaceId, folders } = spaceFor(item);
    firstSpaceId ??= spaceId;
    const parentId = folderFor(spaceId, folders);
    const node: LibraryNode = {
      id: makeId(),
      spaceId,
      parentId,
      kind: "canvas",
      name: item.name,
      order: appendOrder(spaceId, parentId, "canvas"),
      pinned: item.pinned || undefined,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      source: { kind: source.kind, ref: item.ref },
    };
    // Reserve the order slot now; the node is only added to the library once its scene is written.
    nodes = [...nodes, node];
    canvases.push({ item, node });
  }
  const placeholderIds = new Set(canvases.map((c) => c.node.id));
  return {
    library: { ...lib, spaces, nodes: nodes.filter((n) => !placeholderIds.has(n.id)) },
    canvases,
    firstSpaceId,
  };
}

