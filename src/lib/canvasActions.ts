/**
 * Actions on one canvas that touch its file: duplicate, Show in Finder and
 * Export as PNG. Each writes pending edits first, so the file is current.
 */
import { exportToBlob, getNonDeletedElements, restoreElements } from "@excalidraw/excalidraw";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { flushPending } from "./commands";
import { newId } from "./ids";
import { showNotice } from "./notice";
import { repairScene } from "./scene";
import { storage } from "./storage";
import { useApp } from "./store";
import { isOnItsWay } from "./sync";
import { copyName, orderAfter } from "./tree";
import type { Id, LibraryNode } from "./types";

const nodeById = (id: Id) => useApp.getState().library?.nodes.find((n) => n.id === id);

/** Copy a canvas next to the original as "Name copy", and open the copy. */
export async function duplicateCanvas(id: Id): Promise<void> {
  const node = nodeById(id);
  if (!node || node.kind !== "canvas" || isOnItsWay(id)) return;
  await flushPending();
  const copyId = newId();
  try {
    const json = await storage.loadScene(id);
    if (json) await storage.saveScene(copyId, json);
  } catch (e) {
    showNotice({ text: `Couldn't duplicate “${node.name}”: ${String(e)}`, tone: "error" });
    return;
  }
  const now = Date.now();
  useApp.getState().mutateLibrary((lib) => {
    const siblings = lib.nodes.filter((n) => n.spaceId === node.spaceId && n.parentId === node.parentId);
    const copy: LibraryNode = {
      ...node,
      id: copyId,
      name: copyName(node.name, siblings.map((n) => n.name)),
      order: orderAfter(lib.nodes, id),
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };
    return {
      ...lib,
      nodes: [...lib.nodes, copy],
      lastCanvasBySpace: { ...lib.lastCanvasBySpace, [node.spaceId]: copyId },
      activeSpaceId: node.spaceId,
    };
  });
  useApp.getState().setView("canvas");
  useApp.getState().loadThumbnail(copyId);
}

/** Select the canvas's file in Finder (or the file manager). */
export async function revealCanvas(id: Id): Promise<void> {
  if (!isTauri()) {
    showNotice({ text: "Show in Finder works in the desktop app.", tone: "error" });
    return;
  }
  if (isOnItsWay(id)) return;
  await flushPending();
  await invoke("reveal_canvas", { id }).catch((e) => showNotice({ text: String(e), tone: "error" }));
}

/** Render a canvas to PNG (2× scale, with its background) and ask where to save it. */
export async function exportCanvasPng(id: Id): Promise<void> {
  const node = nodeById(id);
  if (!node || node.kind !== "canvas" || isOnItsWay(id)) return;
  await flushPending();
  try {
    const json = await storage.loadScene(id);
    const data = json ? repairScene(JSON.parse(json)) : { elements: [], appState: {}, files: {} };
    const elements = getNonDeletedElements(restoreElements(data.elements ?? [], null, { repairBindings: true }));
    if (elements.length === 0) {
      showNotice({ text: `“${node.name}” is empty, so there's nothing to export.` });
      return;
    }
    const blob = await exportToBlob({
      elements,
      appState: { ...(data.appState ?? {}), exportBackground: true, exportWithDarkMode: false, exportScale: 2 },
      files: data.files ?? {},
      mimeType: "image/png",
    });
    if (!isTauri()) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${node.name || "Untitled"}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
      return;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const saved = await invoke<boolean>("save_png", { name: node.name, pngBase64: btoa(binary) });
    if (saved) showNotice({ text: `Exported “${node.name}” as PNG.` });
  } catch (e) {
    showNotice({ text: `Couldn't export “${node.name}”: ${String(e)}`, tone: "error" });
  }
}
