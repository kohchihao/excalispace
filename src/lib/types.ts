export type Id = string;

export interface Space {
  id: Id;
  name: string;
  /** One or two characters shown on the space chip when it has no glyph. */
  icon: string;
  /** A symbol for the chip (New Space › Icon); see SPACE_GLYPHS. */
  glyph?: string;
  /** CSS colour for the chip and accents. */
  color: string;
  /** Fractional index key; sort ascending. */
  order: string;
  /** When its name, look or place last changed; set by stampChanges (syncFields.ts). */
  changedAt?: number;
}

export type NodeKind = "folder" | "canvas";

export interface LibraryNode {
  id: Id;
  spaceId: Id;
  /** null = top level of the space. */
  parentId: Id | null;
  kind: NodeKind;
  name: string;
  /** Fractional index key among siblings; sort ascending. */
  order: string;
  pinned?: boolean;
  archivedAt?: number;
  createdAt: number;
  updatedAt: number;
  /** When its name, place, pin or archive state last changed; set by stampChanges (syncFields.ts). */
  changedAt?: number;
  /** Folders only: whether the folder is collapsed in the sidebar. */
  collapsed?: boolean;
  /** Where an imported canvas came from (filled in by the importer in M3). */
  source?: { kind: "excalidraw-plus" | "file"; ref: string };
}

export interface Library {
  version: 1;
  spaces: Space[];
  nodes: LibraryNode[];
  activeSpaceId: Id;
  /** The canvas each space last showed, so switching spaces returns to it. */
  lastCanvasBySpace: Record<Id, Id>;
  /**
   * Spaces, folders and canvases deleted here, and when. Sync only passes on
   * deletions listed here; anything else missing is put back.
   */
  deleted?: Record<Id, number>;
}

/** "dirty": edited, not yet written (the Mac close button shows a dot). */
export type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";
