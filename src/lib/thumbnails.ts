import { exportToBlob, getNonDeletedElements, restoreElements } from "@excalidraw/excalidraw";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { repairScene } from "./scene";
import { storage } from "./storage";
import { useApp } from "./store";
import type { Id } from "./types";

/** Long edge of a preview. Cards are ~200–300 px wide, so this stays sharp on Retina. */
const THUMBNAIL_MAX_PX = 480;

interface Scene {
  elements: readonly ExcalidrawElement[];
  appState: Partial<AppState>;
  files: BinaryFiles;
}

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Render and store a canvas preview. An empty canvas gets no preview. */
export async function writeThumbnail(canvasId: Id, { elements, appState, files }: Scene): Promise<void> {
  const { setThumbnail } = useApp.getState();
  const visible = getNonDeletedElements(elements);
  if (visible.length === 0) {
    setThumbnail(canvasId, null);
    await storage.deleteThumbnail(canvasId);
    return;
  }
  const blob = await exportToBlob({
    elements: visible,
    appState: { ...appState, exportBackground: true, exportWithDarkMode: false },
    files: files ?? {},
    mimeType: "image/png",
    maxWidthOrHeight: THUMBNAIL_MAX_PX,
  });
  const dataUrl = await toDataUrl(blob);
  await storage.saveThumbnail(canvasId, dataUrl.slice(dataUrl.indexOf(",") + 1));
  setThumbnail(canvasId, dataUrl);
}

// Rendering is CPU-heavy, so build missing previews one at a time.
let queue: Promise<void> = Promise.resolve();

/**
 * Show the stored preview, or build one from the scene file if there is none
 * (canvases made before previews existed, or imported ones).
 */
export function ensureThumbnail(canvasId: Id): Promise<void> {
  return storage.loadThumbnail(canvasId).then((url) => {
    if (url) return useApp.getState().setThumbnail(canvasId, url);
    queue = queue.then(async () => {
      const json = await storage.loadScene(canvasId);
      if (!json) return;
      const data = repairScene(JSON.parse(json));
      // Files from elsewhere can be older or slightly off; restore fixes them up the way the editor does.
      const elements = restoreElements(data.elements ?? [], null, { repairBindings: true });
      await writeThumbnail(canvasId, { elements, appState: data.appState ?? {}, files: data.files ?? {} });
    }).catch((e) => console.warn(`Preview for ${canvasId} failed`, e));
    return queue;
  });
}
