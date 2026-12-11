import { invoke, isTauri } from "@tauri-apps/api/core";
import { sceneWords } from "./scene";
import type { Id, Library } from "./types";

/** A canvas whose drawing contains the searched words. */
export interface DrawingHit {
  id: Id;
  /** The matching words, trimmed around the match. */
  snippet: string;
}

/**
 * Everything the app persists goes through this interface, so a sync backend
 * can slot in later without touching the UI.
 *
 * On disk (Tauri):
 *   <data dir>/Excalispace/library.json          spaces, folders, canvas metadata
 *   <data dir>/Excalispace/scenes/<id>.excalidraw one standard Excalidraw file per canvas
 *   <data dir>/Excalispace/thumbnails/<id>.png    small previews for the grid
 *   <data dir>/Excalispace/library.excalidrawlib  the editor's shared Library items
 *   <data dir>/Excalispace/backups/               previous library.json
 * The Rust side does the file writes (temp file + rename), so a crash never
 * leaves a half-written file.
 */
export interface StorageAdapter {
  loadLibrary(): Promise<Library | null>;
  saveLibrary(library: Library): Promise<void>;
  loadScene(canvasId: Id): Promise<string | null>;
  saveScene(canvasId: Id, json: string): Promise<void>;
  /** Removes the scene file and its thumbnail. */
  deleteScene(canvasId: Id): Promise<void>;
  /** PNG preview as base64 (no data: prefix). */
  saveThumbnail(canvasId: Id, pngBase64: string): Promise<void>;
  deleteThumbnail(canvasId: Id): Promise<void>;
  /** data: URL, or null when there is none yet. */
  loadThumbnail(canvasId: Id): Promise<string | null>;
  /** The editor's Library (shared by all canvases), as .excalidrawlib JSON. */
  loadLibraryItems(): Promise<string | null>;
  saveLibraryItems(json: string): Promise<void>;
  /** Canvases whose text or frame names contain `query` (case-insensitive). */
  searchScenes(query: string): Promise<DrawingHit[]>;
  /** Human-readable location of the data, for the UI. */
  describe(): Promise<string>;
}

const tauriStorage: StorageAdapter = {
  async loadLibrary() {
    const raw = await invoke<string | null>("load_library");
    return raw ? (JSON.parse(raw) as Library) : null;
  },
  saveLibrary: (library) => invoke("save_library", { json: JSON.stringify(library, null, 2) }),
  loadScene: (canvasId) => invoke<string | null>("load_scene", { id: canvasId }),
  saveScene: (canvasId, json) => invoke("save_scene", { id: canvasId, json }),
  deleteScene: (canvasId) => invoke("delete_scene", { id: canvasId }),
  saveThumbnail: (canvasId, pngBase64) => invoke("save_thumbnail", { id: canvasId, pngBase64 }),
  loadThumbnail: (canvasId) => invoke<string | null>("load_thumbnail", { id: canvasId }),
  deleteThumbnail: (canvasId) => invoke("delete_thumbnail", { id: canvasId }),
  loadLibraryItems: () => invoke<string | null>("load_library_items"),
  saveLibraryItems: (json) => invoke("save_library_items", { json }),
  searchScenes: (query) => invoke<DrawingHit[]>("search_scenes", { query }),
  describe: () => invoke<string>("data_dir"),
};

/** Used when the UI runs in a plain browser (`npm run dev`), so it can be worked on without Tauri. */
const browserStorage: StorageAdapter = {
  async loadLibrary() {
    const raw = localStorage.getItem("excalispace:library");
    return raw ? (JSON.parse(raw) as Library) : null;
  },
  async saveLibrary(library) {
    localStorage.setItem("excalispace:library", JSON.stringify(library));
  },
  async loadScene(canvasId) {
    return localStorage.getItem(`excalispace:scene:${canvasId}`);
  },
  async saveScene(canvasId, json) {
    localStorage.setItem(`excalispace:scene:${canvasId}`, json);
  },
  async deleteScene(canvasId) {
    localStorage.removeItem(`excalispace:scene:${canvasId}`);
    localStorage.removeItem(`excalispace:thumb:${canvasId}`);
  },
  async saveThumbnail(canvasId, pngBase64) {
    localStorage.setItem(`excalispace:thumb:${canvasId}`, `data:image/png;base64,${pngBase64}`);
  },
  async deleteThumbnail(canvasId) {
    localStorage.removeItem(`excalispace:thumb:${canvasId}`);
  },
  async loadThumbnail(canvasId) {
    return localStorage.getItem(`excalispace:thumb:${canvasId}`);
  },
  async loadLibraryItems() {
    return localStorage.getItem("excalispace:libitems");
  },
  async saveLibraryItems(json) {
    localStorage.setItem("excalispace:libitems", json);
  },
  async searchScenes(query) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits: DrawingHit[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (!key.startsWith("excalispace:scene:")) continue;
      const word = sceneWords(localStorage.getItem(key) ?? "").find((w) => w.toLowerCase().includes(q));
      if (word) hits.push({ id: key.slice("excalispace:scene:".length), snippet: word.slice(0, 70) });
    }
    return hits;
  },
  async describe() {
    return "browser localStorage (dev only)";
  },
};

export const storage: StorageAdapter = isTauri() ? tauriStorage : browserStorage;
