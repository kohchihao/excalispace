import { invoke } from "@tauri-apps/api/core";
import { repairScene } from "./scene";
import { storage } from "./storage";
import { planImport, type ImportItem, type ImportOptions, type ImportSource, type SourceKind } from "./importPlan";
import { useApp } from "./store";
import type { Id } from "./types";

export * from "./importPlan";

/**
 * Bringing existing drawings in. A source (a folder on disk, picked files, or
 * Excalidraw+) becomes a list of ImportItems; the dialog previews them, then
 * runImport writes each one as a canvas.
 */

interface FoundFile {
  path: string;
  folders: string[];
  name: string;
  size: number;
  modified: number;
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

const fromFoundFile = (f: FoundFile): ImportItem => ({
  ref: f.path,
  name: f.name,
  folders: f.folders,
  createdAt: f.modified || Date.now(),
  updatedAt: f.modified || Date.now(),
});

export async function sourceFromFolder(path: string): Promise<ImportSource> {
  const res = await invoke<{ files: FoundFile[]; truncated: boolean }>("scan_import_folder", { path });
  return { kind: "file", title: baseName(path), items: res.files.map(fromFoundFile), truncated: res.truncated };
}

export async function sourceFromFiles(paths: string[]): Promise<ImportSource> {
  const files = await invoke<FoundFile[]>("describe_import_files", { paths });
  return { kind: "file", title: "Imported", items: files.map(fromFoundFile) };
}

interface PlusList {
  collections: { id: string; name: string | null; emoji: string | null }[];
  scenes: {
    id: string;
    name: string | null;
    collection: string | null;
    pinned: boolean;
    created: string | null;
    updated: string | null;
    isUntitled: boolean;
  }[];
}

const parseTime = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : Date.now();
};

/** The scenes your Excalidraw+ key can see, each in a folder named after its collection. */
export async function sourceFromPlus(): Promise<ImportSource> {
  const list = await invoke<PlusList>("plus_list");
  const collectionName = new Map(list.collections.map((c) => [c.id, c.name?.trim() || "Untitled collection"]));
  collectionName.set("private", collectionName.get("private") ?? "Private");
  return {
    kind: "excalidraw-plus",
    title: "Excalidraw+",
    items: list.scenes.map((s) => ({
      ref: s.id,
      name: s.isUntitled || !s.name?.trim() ? "Untitled" : s.name.trim(),
      folders: [s.collection ? (collectionName.get(s.collection) ?? "Other") : "Other"],
      createdAt: parseTime(s.created),
      updatedAt: parseTime(s.updated),
      pinned: s.pinned,
    })),
  };
}

/** Read one item's scene as .excalidraw JSON. */
async function loadItem(kind: SourceKind, item: ImportItem): Promise<{ json: string; missingFiles: number }> {
  if (kind === "file") return { json: await invoke<string>("read_import_file", { path: item.ref }), missingFiles: 0 };
  return JSON.parse(await invoke<string>("plus_fetch_scene", { id: item.ref }));
}

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

export interface ImportProgress {
  done: number;
  total: number;
  failed: { name: string; error: string }[];
  /** Scenes that came in without some of their images. */
  missingImages: number;
}

/**
 * Write every planned canvas. Each canvas appears in the sidebar as soon as its
 * file is saved, so stopping halfway leaves a consistent library.
 */
export async function runImport(
  source: ImportSource,
  items: ImportItem[],
  options: ImportOptions,
  onProgress: (p: ImportProgress) => void,
  shouldStop: () => boolean,
): Promise<{ progress: ImportProgress; firstSpaceId: Id | null }> {
  const app = useApp.getState();
  const lib = app.library!;
  const plan = planImport(lib, source, items, options);
  app.mutateLibrary(() => plan.library);

  const progress: ImportProgress = { done: 0, total: plan.canvases.length, failed: [], missingImages: 0 };
  onProgress({ ...progress });
  for (const { item, node } of plan.canvases) {
    if (shouldStop()) break;
    try {
      const { json, missingFiles } = await loadItem(source.kind, item);
      await storage.saveScene(node.id, JSON.stringify(repairScene(JSON.parse(json))));
      progress.missingImages += missingFiles > 0 ? 1 : 0;
      useApp.getState().mutateLibrary((l) => ({
        ...l,
        nodes: [...l.nodes, node],
        lastCanvasBySpace: l.lastCanvasBySpace[node.spaceId]
          ? l.lastCanvasBySpace
          : { ...l.lastCanvasBySpace, [node.spaceId]: node.id },
      }));
    } catch (e) {
      progress.failed.push({ name: [...item.folders, item.name].join(" / "), error: String(e) });
    }
    progress.done += 1;
    onProgress({ ...progress });
  }
  // Drop folders that ended up empty because every canvas in them failed or the import was stopped.
  useApp.getState().mutateLibrary((l) => {
    const created = new Set(plan.library.nodes.filter((n) => !lib.nodes.some((o) => o.id === n.id)).map((n) => n.id));
    let nodes = l.nodes;
    for (;;) {
      const empty = nodes.filter((n) => created.has(n.id) && !nodes.some((c) => c.parentId === n.id));
      if (empty.length === 0) break;
      const gone = new Set(empty.map((n) => n.id));
      nodes = nodes.filter((n) => !gone.has(n.id));
    }
    const newSpaces = new Set(plan.library.spaces.filter((s) => !lib.spaces.some((o) => o.id === s.id)).map((s) => s.id));
    const spaces = l.spaces.filter((s) => !newSpaces.has(s.id) || nodes.some((n) => n.spaceId === s.id));
    return { ...l, nodes, spaces };
  });
  return { progress, firstSpaceId: plan.firstSpaceId };
}
