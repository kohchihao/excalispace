import { create } from "zustand";
import { iconFor, newId, SPACE_COLORS } from "./ids";
import { fixActiveCanvases, newSpace, repairLibrary } from "./repair";
import { setSpaceColor as recolorSpace } from "./spaces";
import { storage } from "./storage";
import { stampChanges } from "./syncFields";
import { ensureThumbnail } from "./thumbnails";
import {
  ancestorsOf,
  canvasesInOrder,
  childrenOf,
  deletesOpenCanvas,
  descendantsOf,
  isHidden,
  orderAfterLast,
  orderBeforeFirst,
  parentForNewItem,
  stepOrder,
  placeNode,
  sortByOrder,
  type DropTarget,
} from "./tree";
import type { Id, Library, LibraryNode, SaveState, Space } from "./types";

const LIBRARY_SAVE_DELAY_MS = 300;
const LIBRARY_ITEMS_SAVE_DELAY_MS = 800;

function defaultLibrary(): Library {
  const now = Date.now();
  const space = newSpace("Personal");
  const canvas: LibraryNode = {
    id: newId(),
    spaceId: space.id,
    parentId: null,
    kind: "canvas",
    name: "Untitled",
    order: "a0",
    createdAt: now,
    updatedAt: now,
  };
  return {
    version: 1,
    spaces: [space],
    nodes: [canvas],
    activeSpaceId: space.id,
    lastCanvasBySpace: { [space.id]: canvas.id },
  };
}

/** What the main area shows. */
export type MainView = "canvas" | "grid" | "archive";
/** The ⌘O bar: jump to anything, or pick where to move a canvas or folder. */
export type Jump = { mode: "open" } | { mode: "move"; nodeId: Id };
/** Sidebar search: which spaces, and whether to look inside drawings too. */
export interface SearchOptions {
  scope: "space" | "all";
  inDrawings: boolean;
}
/** The New Space popover, or editing an existing space in it. */
export type SpaceEditor = { mode: "new" } | { mode: "edit"; spaceId: Id };
export type SettingsPane = "general" | "sync" | "appearance";
/**
 * Where new canvases go: the folder last clicked in the sidebar (or the space
 * root), or the folder of the canvas last opened. `clicked` marks a folder the
 * user picked, which the sidebar highlights.
 */
export interface FocusFolder {
  spaceId: Id;
  folderId: Id | null;
  clicked: boolean;
}

interface AppState {
  library: Library | null;
  /** Items in the editor's Library sidebar, shared by every canvas. */
  libraryItems: readonly unknown[];
  /** Canvas previews as data: URLs; null = looked, none yet. */
  thumbnails: Record<Id, string | null>;
  /** Canvases whose file sync is replacing right now; the editor stays off them. */
  held: readonly Id[];
  view: MainView;
  jump: Jump | null;
  loadError: string | null;
  saveState: SaveState;
  /** Node or space currently being renamed inline. */
  editingId: Id | null;
  /** Node waiting for its inline delete confirmation. */
  confirmDeleteId: Id | null;
  search: string;
  sidebarHidden: boolean;
  focusMode: boolean;
  focusFolder: FocusFolder | null;
  /** Make this folder (null = the space root) where new canvases go. */
  setFocusFolder(folderId: Id | null): void;

  init(): Promise<void>;
  setSaveState(s: SaveState): void;
  setEditing(id: Id | null): void;
  setConfirmDelete(id: Id | null): void;
  setSearch(q: string): void;
  toggleSidebar(): void;
  toggleFocusMode(): void;

  selectSpace(id: Id): void;
  selectSpaceByIndex(index: number): void;
  /** Go to the next (1) or previous (-1) space in the space bar; stops at the ends. */
  stepSpace(direction: 1 | -1): void;
  /** Add a space and switch to it. Without details it gets a name to edit inline. */
  createSpace(details?: { name: string; color: string; glyph?: string }): void;
  updateSpace(id: Id, patch: Partial<Pick<Space, "name" | "color" | "glyph">>): void;
  /** Move a space one step left (-1) or right (1) in the space bar. */
  moveSpace(id: Id, direction: 1 | -1): void;
  renameSpace(id: Id, name: string): void;
  setSpaceColor(id: Id, color: string): void;
  deleteSpace(id: Id): void;

  openCanvas(id: Id): void;
  /** Open a canvas with the sidebar and title hidden. */
  openInFocus(id: Id): void;
  cycleCanvas(direction: 1 | -1): void;
  createCanvas(parentId?: Id | null): void;
  createFolder(parentId?: Id | null): void;
  renameNode(id: Id, name: string): void;
  toggleCollapsed(id: Id): void;
  togglePinned(id: Id): void;
  deleteNode(id: Id): void;

  setView(view: MainView): void;
  openJump(jump: Jump): void;
  closeJump(): void;
  moveNode(id: Id, target: DropTarget): void;
  archiveNode(id: Id): void;
  restoreNode(id: Id): void;
  /** Select a folder's space and expand the folders above it so it shows in the sidebar. */
  revealNode(id: Id): void;
  /** Apply a change to the whole library (used by the importer). */
  mutateLibrary(fn: (lib: Library) => Library): void;
  importOpen: boolean;
  setImportOpen(open: boolean): void;
  searchOptions: SearchOptions;
  setSearchOptions(patch: Partial<SearchOptions>): void;
  spaceEditor: SpaceEditor | null;
  setSpaceEditor(editor: SpaceEditor | null): void;
  settings: SettingsPane | null;
  setSettings(pane: SettingsPane | null): void;
  welcomeOpen: boolean;
  setWelcomeOpen(open: boolean): void;
  /** Note that a canvas was edited (sorts it as recent). */
  touchCanvas(id: Id): void;
  setThumbnail(id: Id, url: string | null): void;
  loadThumbnail(id: Id): void;
  setLibraryItems(items: readonly unknown[]): void;
}

let libraryTimer: ReturnType<typeof setTimeout> | undefined;
let libraryItemsTimer: ReturnType<typeof setTimeout> | undefined;
let libraryItemsUnsaved = false;

export const useApp = create<AppState>()((set, get) => {
  /** Apply a change made here: note what changed (for sync) and schedule a debounced write. */
  const update = (fn: (lib: Library) => Library) => {
    const lib = get().library;
    if (!lib) return;
    set({ library: stampChanges(lib, fn(lib), Date.now()) });
    clearTimeout(libraryTimer);
    libraryTimer = setTimeout(() => void flushLibrary(), LIBRARY_SAVE_DELAY_MS);
  };

  /** Where a new item goes when no folder is given: the folder in focus, else beside the open canvas. */
  const defaultParent = (lib: Library): Id | null => {
    const focus = get().focusFolder;
    const focused = focus && focus.spaceId === lib.activeSpaceId ? focus.folderId : undefined;
    return parentForNewItem(lib.nodes, lib.activeSpaceId, focused, lib.lastCanvasBySpace[lib.activeSpaceId]);
  };

  const addNode = (kind: LibraryNode["kind"], parentId: Id | null | undefined) => {
    const id = newId();
    update((lib) => {
      const parent = parentId === undefined ? defaultParent(lib) : parentId;
      const now = Date.now();
      const node: LibraryNode = {
        id,
        spaceId: lib.activeSpaceId,
        parentId: parent,
        kind,
        name: kind === "canvas" ? "Untitled" : "New folder",
        // Newest first: a new canvas or folder goes before its first sibling
        // (folders still list above canvases).
        order: orderBeforeFirst(childrenOf(lib.nodes, lib.activeSpaceId, parent)),
        createdAt: now,
        updatedAt: now,
      };
      // Make sure the new item is visible: expand the folder it lands in and the ones above it.
      const toOpen = new Set(parent ? [parent, ...ancestorsOf(lib.nodes, parent).map((a) => a.id)] : []);
      const nodes = lib.nodes.map((n) => (toOpen.has(n.id) && n.collapsed ? { ...n, collapsed: false } : n));
      return {
        ...lib,
        nodes: [...nodes, node],
        lastCanvasBySpace:
          kind === "canvas" ? { ...lib.lastCanvasBySpace, [lib.activeSpaceId]: id } : lib.lastCanvasBySpace,
      };
    });
    set({ editingId: id, search: "" });
  };

  return {
    library: null,
    libraryItems: [],
    thumbnails: {},
    held: [],
    view: "canvas",
    jump: null,
    loadError: null,
    saveState: "idle",
    editingId: null,
    confirmDeleteId: null,
    search: "",
    sidebarHidden: false,
    focusMode: false,
    focusFolder: null,

    setFocusFolder(folderId) {
      const lib = get().library;
      if (lib) set({ focusFolder: { spaceId: lib.activeSpaceId, folderId, clicked: true } });
    },

    async init() {
      try {
        const [loaded, items] = await Promise.all([storage.loadLibrary(), storage.loadLibraryItems()]);
        if (items) {
          const parsed = JSON.parse(items);
          set({ libraryItems: parsed.libraryItems ?? parsed.library ?? [] });
        }
        if (loaded) {
          set({ library: repairLibrary(loaded) });
        } else {
          // First launch: a fresh library, and the welcome window over it.
          const lib = defaultLibrary();
          set({ library: lib, welcomeOpen: true });
          await storage.saveLibrary(lib);
        }
      } catch (e) {
        set({ loadError: String(e) });
      }
    },

    setSaveState: (saveState) => set({ saveState }),
    setEditing: (editingId) => set({ editingId, confirmDeleteId: null }),
    setConfirmDelete: (confirmDeleteId) => set({ confirmDeleteId, editingId: null }),
    setSearch: (search) => set({ search }),
    toggleSidebar: () => set((s) => ({ sidebarHidden: !s.sidebarHidden })),
    toggleFocusMode: () => set((s) => ({ focusMode: !s.focusMode })),

    selectSpace(id) {
      update((lib) => ({ ...lib, activeSpaceId: id }));
      set({ search: "", editingId: null, confirmDeleteId: null });
    },

    selectSpaceByIndex(index) {
      const lib = get().library;
      const space = lib && sortByOrder(lib.spaces)[index];
      if (space) get().selectSpace(space.id);
    },

    stepSpace(direction) {
      const lib = get().library;
      if (!lib) return;
      const spaces = sortByOrder(lib.spaces);
      const at = spaces.findIndex((s) => s.id === lib.activeSpaceId);
      const next = spaces[at + direction];
      if (next) get().selectSpace(next.id);
    },

    createSpace(details) {
      const id = newId();
      const name = details?.name.trim() || "New space";
      update((lib) => ({
        ...lib,
        spaces: [
          ...lib.spaces,
          {
            id,
            name,
            icon: iconFor(name),
            glyph: details?.glyph,
            color: details?.color ?? SPACE_COLORS[lib.spaces.length % SPACE_COLORS.length],
            order: orderAfterLast(lib.spaces),
          },
        ],
        activeSpaceId: id,
      }));
      set({ editingId: details ? null : id, search: "", view: "canvas", spaceEditor: null });
    },

    updateSpace(id, patch) {
      update((lib) => ({
        ...lib,
        spaces: lib.spaces.map((s) => {
          if (s.id !== id) return s;
          const name = patch.name?.trim() || s.name;
          return { ...s, ...patch, name, icon: iconFor(name) };
        }),
      }));
    },

    moveSpace(id, direction) {
      update((lib) => {
        const orders = stepOrder(lib.spaces, id, direction);
        if (!orders) return lib;
        return { ...lib, spaces: lib.spaces.map((s) => (orders.has(s.id) ? { ...s, order: orders.get(s.id)! } : s)) };
      });
    },

    renameSpace(id, name) {
      const trimmed = name.trim();
      if (trimmed) {
        update((lib) => ({
          ...lib,
          spaces: lib.spaces.map((s) => (s.id === id ? { ...s, name: trimmed, icon: iconFor(trimmed) } : s)),
        }));
      }
      set({ editingId: null });
    },

    setSpaceColor(id, color) {
      update((lib) => recolorSpace(lib, id, color));
    },

    deleteSpace(id) {
      const lib = get().library;
      if (!lib || lib.spaces.length <= 1) return;
      const doomed = lib.nodes.filter((n) => n.spaceId === id && n.kind === "canvas");
      update((l) => {
        const spaces = l.spaces.filter((s) => s.id !== id);
        const { [id]: _removed, ...lastCanvasBySpace } = l.lastCanvasBySpace;
        return {
          ...l,
          spaces,
          nodes: l.nodes.filter((n) => n.spaceId !== id),
          activeSpaceId: l.activeSpaceId === id ? sortByOrder(spaces)[0].id : l.activeSpaceId,
          lastCanvasBySpace,
        };
      });
      set({ confirmDeleteId: null });
      for (const c of doomed) void storage.deleteScene(c.id);
    },

    openCanvas(id) {
      set({ view: "canvas" });
      update((lib) => {
        const node = lib.nodes.find((n) => n.id === id);
        if (!node) return lib;
        // Opening a canvas makes its folder the place new canvases go.
        set({ focusFolder: { spaceId: node.spaceId, folderId: node.parentId, clicked: false } });
        return {
          ...lib,
          activeSpaceId: node.spaceId,
          lastCanvasBySpace: { ...lib.lastCanvasBySpace, [node.spaceId]: id },
        };
      });
    },

    openInFocus(id) {
      get().openCanvas(id);
      set({ focusMode: true });
    },

    cycleCanvas(direction) {
      const lib = get().library;
      if (!lib) return;
      const list = canvasesInOrder(lib.nodes, lib.activeSpaceId);
      if (list.length < 2) return;
      const current = list.findIndex((n) => n.id === lib.lastCanvasBySpace[lib.activeSpaceId]);
      const next = list[(current + direction + list.length) % list.length];
      get().openCanvas(next.id);
    },

    createCanvas: (parentId) => addNode("canvas", parentId),
    createFolder: (parentId) => addNode("folder", parentId),

    renameNode(id, name) {
      const trimmed = name.trim();
      if (trimmed) {
        update((lib) => ({
          ...lib,
          nodes: lib.nodes.map((n) => (n.id === id ? { ...n, name: trimmed, updatedAt: Date.now() } : n)),
        }));
      }
      set({ editingId: null });
    },

    toggleCollapsed(id) {
      update((lib) => ({
        ...lib,
        nodes: lib.nodes.map((n) => (n.id === id ? { ...n, collapsed: !n.collapsed } : n)),
      }));
    },

    togglePinned(id) {
      update((lib) => ({
        ...lib,
        nodes: lib.nodes.map((n) => (n.id === id ? { ...n, pinned: !n.pinned } : n)),
      }));
    },

    deleteNode(id) {
      const lib = get().library;
      if (!lib) return;
      const doomed = descendantsOf(lib.nodes, id);
      const doomedIds = new Set(doomed.map((n) => n.id));
      // Deleting the open canvas shows the space's canvas grid, not some other canvas.
      const openId = get().view === "canvas" ? lib.lastCanvasBySpace[lib.activeSpaceId] : undefined;
      const toGrid = deletesOpenCanvas(lib.nodes, openId, id);
      update((l) => fixActiveCanvases({ ...l, nodes: l.nodes.filter((n) => !doomedIds.has(n.id)) }));
      set(toGrid ? { confirmDeleteId: null, view: "grid", editingId: null } : { confirmDeleteId: null });
      for (const n of doomed) if (n.kind === "canvas") void storage.deleteScene(n.id);
    },

    setView: (view) => set({ view, editingId: null, confirmDeleteId: null }),
    openJump: (jump) => set({ jump }),
    closeJump: () => set({ jump: null }),

    moveNode(id, target) {
      update((lib) => {
        const nodes = placeNode(lib.nodes, id, target);
        if (nodes === lib.nodes) return lib;
        // Open the folder it landed in, so the move is visible.
        const opened = nodes.map((n) => (n.id === target.parentId ? { ...n, collapsed: false } : n));
        // Moving the canvas you're looking at takes you along with it.
        const follow = lib.lastCanvasBySpace[lib.activeSpaceId] === id && target.spaceId !== lib.activeSpaceId;
        const moved = follow
          ? {
              ...lib,
              nodes: opened,
              activeSpaceId: target.spaceId,
              lastCanvasBySpace: { ...lib.lastCanvasBySpace, [target.spaceId]: id },
            }
          : { ...lib, nodes: opened };
        return fixActiveCanvases(moved);
      });
    },

    archiveNode(id) {
      update((lib) =>
        fixActiveCanvases({
          ...lib,
          nodes: lib.nodes.map((n) => (n.id === id ? { ...n, archivedAt: Date.now(), pinned: false } : n)),
        }),
      );
    },

    restoreNode(id) {
      update((lib) => {
        const node = lib.nodes.find((n) => n.id === id);
        if (!node) return lib;
        // If its folder is gone or still archived, bring it back at the top of the space.
        const parentOk = !node.parentId || (lib.nodes.some((n) => n.id === node.parentId) && !isHidden(lib.nodes, node.parentId));
        const nodes = lib.nodes.map((n) =>
          n.id === id ? { ...n, archivedAt: undefined, parentId: parentOk ? n.parentId : null } : n,
        );
        return fixActiveCanvases({ ...lib, nodes });
      });
    },

    revealNode(id) {
      update((lib) => {
        const node = lib.nodes.find((n) => n.id === id);
        if (!node) return lib;
        const open = new Set([...ancestorsOf(lib.nodes, id).map((a) => a.id), id]);
        return {
          ...lib,
          activeSpaceId: node.spaceId,
          nodes: lib.nodes.map((n) => (open.has(n.id) && n.kind === "folder" ? { ...n, collapsed: false } : n)),
        };
      });
      set({ view: "canvas", search: "" });
    },

    mutateLibrary: (fn) => update(fn),
    importOpen: false,
    setImportOpen: (importOpen) => set({ importOpen }),
    searchOptions: { scope: "space", inDrawings: true },
    setSearchOptions: (patch) => set((s) => ({ searchOptions: { ...s.searchOptions, ...patch } })),
    spaceEditor: null,
    setSpaceEditor: (spaceEditor) => set({ spaceEditor }),
    settings: null,
    setSettings: (settings) => set({ settings }),
    welcomeOpen: false,
    setWelcomeOpen: (welcomeOpen) => set({ welcomeOpen }),

    touchCanvas(id) {
      update((lib) => ({
        ...lib,
        nodes: lib.nodes.map((n) => (n.id === id ? { ...n, updatedAt: Date.now() } : n)),
      }));
    },

    setThumbnail: (id, url) => set((s) => ({ thumbnails: { ...s.thumbnails, [id]: url } })),

    loadThumbnail(id) {
      if (id in get().thumbnails) return;
      set((s) => ({ thumbnails: { ...s.thumbnails, [id]: null } }));
      void ensureThumbnail(id).catch((e) => console.warn("Thumbnail failed", e));
    },

    setLibraryItems(items) {
      set({ libraryItems: items });
      libraryItemsUnsaved = true;
      clearTimeout(libraryItemsTimer);
      libraryItemsTimer = setTimeout(() => void flushLibraryItems(), LIBRARY_ITEMS_SAVE_DELAY_MS);
    },
  };
});

/** Write the library now (used by the debounce and before the window closes). False if that failed. */
export async function flushLibrary(): Promise<boolean> {
  clearTimeout(libraryTimer);
  const lib = useApp.getState().library;
  if (!lib) return false;
  try {
    await storage.saveLibrary(lib);
    return true;
  } catch (e) {
    console.error("Saving library failed", e);
    useApp.getState().setSaveState("error");
    return false;
  }
}

/** Write the editor's shared Library now, if it changed. False if that failed. */
export async function flushLibraryItems(): Promise<boolean> {
  clearTimeout(libraryItemsTimer);
  if (!libraryItemsUnsaved) return true;
  libraryItemsUnsaved = false;
  const libraryItems = useApp.getState().libraryItems;
  try {
    await storage.saveLibraryItems(JSON.stringify({ type: "excalidrawlib", version: 2, source: "excalispace", libraryItems }));
    return true;
  } catch (e) {
    console.error("Saving library items failed", e);
    libraryItemsUnsaved = true; // the next flush tries again
    return false;
  }
}
