import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  Excalidraw,
  MainMenu,
  WelcomeScreen,
  getSceneVersion,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI, ExcalidrawInitialDataState, LibraryItems } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import "@excalidraw/excalidraw/index.css";
import { LAYOUT_SETTLED } from "../lib/layout";
import { repairScene } from "../lib/scene";
import { storage } from "../lib/storage";
import { writeThumbnail } from "../lib/thumbnails";
import { useApp } from "../lib/store";
import type { Id } from "../lib/types";

const SCENE_SAVE_DELAY_MS = 500;

/** Saves that haven't been written yet, so they can be flushed before the window closes. */
const pendingSaves = new Map<Id, () => Promise<boolean>>();
/** Saves and previews being written right now. */
const savesRunning = new Set<Promise<boolean>>();
/** Saves go one after the other, so an older one never lands on a newer one. */
let lastSave: Promise<boolean> = Promise.resolve(true);
const previewsRunning = new Set<Promise<void>>();

function track<T>(running: Set<Promise<T>>, work: Promise<T>): Promise<T> {
  running.add(work);
  void work.finally(() => running.delete(work));
  return work;
}

/** Write every pending drawing, and wait for the ones on their way. False if one failed. */
export async function flushScenes(): Promise<boolean> {
  for (const save of [...pendingSaves.values()]) void save();
  const results = await Promise.all(savesRunning);
  return results.every(Boolean);
}

/** Wait until no preview is being written, so an old one can't land on a new drawing. */
export async function settlePreviews(): Promise<void> {
  await Promise.all(previewsRunning);
}

let editor: ExcalidrawImperativeAPI | null = null;
let lastEditAt = -Infinity;
let pointerDown = false;
window.addEventListener("pointerdown", () => (pointerDown = true), true);
for (const end of ["pointerup", "pointercancel"]) window.addEventListener(end, () => (pointerDown = false), true);
window.addEventListener("blur", () => (pointerDown = false));

/** Pauses this long count as done with a stroke, and with a text that was left open. */
const DRAWING_PAUSE_MS = 3000;
const TYPING_PAUSE_MS = 60_000;

/** Someone is in the middle of drawing or typing on the open canvas. */
export function isDrawing(): boolean {
  if (!editor) return false;
  const typing = editor.getAppState().editingTextElement !== null;
  return pointerDown || performance.now() - lastEditAt < (typing ? TYPING_PAUSE_MS : DRAWING_PAUSE_MS);
}

/** Something was drawn after `time` (performance.now). */
export const drawnSince = (time: number) => lastEditAt > time;

/** Show another set of shapes in the open editor's Library sidebar. */
export function showLibraryItems(items: readonly unknown[]): void {
  void editor?.updateLibrary({ libraryItems: items as LibraryItems, merge: false });
}

interface Snapshot {
  elements: readonly ExcalidrawElement[];
  appState: AppState;
  files: BinaryFiles;
}

/** Changes worth writing to disk: drawing, background colour, images. */
const contentSignature = ({ elements, appState, files }: Snapshot) =>
  `${getSceneVersion(elements)}|${appState.viewBackgroundColor}|${Object.keys(files).length}`;

/** Where the user is looking; saved on leave so each canvas reopens where it was. */
const viewportSignature = ({ appState }: Snapshot) =>
  `${Math.round(appState.scrollX)}|${Math.round(appState.scrollY)}|${appState.zoom.value}`;

function serialize({ elements, appState, files }: Snapshot): string {
  // Standard .excalidraw file, plus the viewport so the canvas reopens where you left it.
  // Extra appState keys are ignored by other Excalidraw apps.
  const data = JSON.parse(serializeAsJSON(elements, appState, files, "local"));
  data.appState = { ...data.appState, scrollX: appState.scrollX, scrollY: appState.scrollY, zoom: appState.zoom };
  return JSON.stringify(data);
}

/** The file as it is, with another viewport. Null when there is none, or it can't be read. */
function withViewport(json: string | null, { scrollX, scrollY, zoom }: AppState): string | null {
  if (!json) return null;
  try {
    const data = JSON.parse(json);
    return JSON.stringify({ ...data, appState: { ...data.appState, scrollX, scrollY, zoom } });
  } catch {
    return null;
  }
}

interface Props {
  canvasId: Id;
  theme: "light" | "dark";
  zen: boolean;
}

/**
 * One Excalidraw editor bound to one canvas file. The parent renders it with
 * key={canvasId}, so each canvas gets a fresh editor and its own undo history.
 */
export function CanvasView({ canvasId, theme, zen }: Props) {
  const setSaveState = useApp((s) => s.setSaveState);
  const touchCanvas = useApp((s) => s.touchCanvas);
  const latest = useRef<Snapshot | null>(null);
  const savedContent = useRef<string | null>(null);
  const savedViewport = useRef<string | null>(null);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const initialData = useMemo(
    () => async (): Promise<ExcalidrawInitialDataState | null> => {
      const json = await storage.loadScene(canvasId);
      if (!json) return { libraryItems: useApp.getState().libraryItems as LibraryItems };
      const data = repairScene(JSON.parse(json));
      const hasViewport = typeof data.appState?.scrollX === "number";
      return {
        elements: data.elements,
        appState: data.appState,
        files: data.files,
        scrollToContent: !hasViewport,
        // The editor's Library sidebar is shared by every canvas.
        libraryItems: useApp.getState().libraryItems as LibraryItems,
      };
    },
    [canvasId],
  );

  const saveAgain = useRef<() => Promise<boolean>>(async () => true);
  const write = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    pendingSaves.delete(canvasId);
    const snap = latest.current;
    if (!snap) return true;
    const content = contentSignature(snap);
    const viewport = viewportSignature(snap);
    if (content === savedContent.current && viewport === savedViewport.current) return true;
    const contentChanged = content !== savedContent.current;
    setSaveState("saving");
    try {
      // Loading gives elements from older files new version numbers. Someone who only
      // looked around keeps the file's own, or sync would take that for an edit.
      // And a canvas nobody drew on stays without a file.
      const json = contentChanged ? serialize(snap) : withViewport(await storage.loadScene(canvasId), snap.appState);
      if (json) await storage.saveScene(canvasId, json);
      savedContent.current = content;
      savedViewport.current = viewport;
      setSaveState("saved");
      if (contentChanged) {
        touchCanvas(canvasId);
        // The preview is a nice-to-have; a failure here shouldn't mark the save as failed.
        void track(
          previewsRunning,
          writeThumbnail(canvasId, snap).catch((e) => console.warn("Thumbnail failed", e)),
        );
      }
      return true;
    } catch (e) {
      console.error(`Saving canvas ${canvasId} failed`, e);
      setSaveState("error");
      // Still unsaved, so the next flush tries again and sync keeps its hands off.
      if (mounted.current && !pendingSaves.has(canvasId)) pendingSaves.set(canvasId, saveAgain.current);
      return false;
    }
  }, [canvasId, setSaveState, touchCanvas]);
  const save = useCallback(() => track(savesRunning, (lastSave = lastSave.then(write))), [write]);
  saveAgain.current = save;

  const onChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
      const snap = { elements, appState, files };
      latest.current = snap;
      // The first onChange is the scene we just loaded: remember it, don't write it back.
      if (savedContent.current === null) {
        savedContent.current = contentSignature(snap);
        savedViewport.current = viewportSignature(snap);
        return;
      }
      // Panning and zooming alone are saved when you leave the canvas, not on every frame.
      pendingSaves.set(canvasId, save);
      if (contentSignature(snap) === savedContent.current) return;
      lastEditAt = performance.now();
      if (useApp.getState().saveState !== "dirty") setSaveState("dirty");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), SCENE_SAVE_DELAY_MS);
    },
    [canvasId, save, setSaveState],
  );

  // Switching canvas (unmount) writes anything still pending.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void save();
    };
  }, [save]);

  // After the sidebar or header finishes animating, re-measure where the canvas
  // sits, so pointer positions line up exactly (see LAYOUT_SETTLED in App).
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  useEffect(() => {
    const onSettled = () => api.current?.refresh();
    window.addEventListener(LAYOUT_SETTLED, onSettled);
    return () => {
      window.removeEventListener(LAYOUT_SETTLED, onSettled);
      if (editor === api.current) editor = null;
    };
  }, []);

  return (
    <Excalidraw
      excalidrawAPI={(a) => (editor = api.current = a)}
      initialData={initialData}
      onChange={onChange}
      onLibraryChange={(items) => useApp.getState().setLibraryItems(items)}
      theme={theme}
      zenModeEnabled={zen}
      UIOptions={{
        canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false },
      }}
    >
      <MainMenu>
        <MainMenu.DefaultItems.SaveAsImage />
        <MainMenu.DefaultItems.Export />
        <MainMenu.DefaultItems.ClearCanvas />
        <MainMenu.Separator />
        <MainMenu.DefaultItems.ChangeCanvasBackground />
      </MainMenu>
      <WelcomeScreen>
        <WelcomeScreen.Hints.MenuHint />
        <WelcomeScreen.Hints.ToolbarHint />
        <WelcomeScreen.Hints.HelpHint />
      </WelcomeScreen>
    </Excalidraw>
  );
}
