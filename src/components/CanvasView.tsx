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
const pendingSaves = new Map<Id, () => Promise<void>>();

export async function flushScenes(): Promise<void> {
  await Promise.all([...pendingSaves.values()].map((save) => save()));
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

  const save = useCallback(async () => {
    clearTimeout(timer.current);
    pendingSaves.delete(canvasId);
    const snap = latest.current;
    if (!snap) return;
    const content = contentSignature(snap);
    const viewport = viewportSignature(snap);
    if (content === savedContent.current && viewport === savedViewport.current) return;
    const contentChanged = content !== savedContent.current;
    setSaveState("saving");
    try {
      await storage.saveScene(canvasId, serialize(snap));
      savedContent.current = content;
      savedViewport.current = viewport;
      setSaveState("saved");
      if (contentChanged) {
        touchCanvas(canvasId);
        // The preview is a nice-to-have; a failure here shouldn't mark the save as failed.
        void writeThumbnail(canvasId, snap).catch((e) => console.warn("Thumbnail failed", e));
      }
    } catch (e) {
      console.error(`Saving canvas ${canvasId} failed`, e);
      setSaveState("error");
    }
  }, [canvasId, setSaveState, touchCanvas]);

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
      if (useApp.getState().saveState !== "dirty") setSaveState("dirty");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), SCENE_SAVE_DELAY_MS);
    },
    [canvasId, save, setSaveState],
  );

  // Switching canvas (unmount) writes anything still pending.
  useEffect(() => () => void save(), [save]);

  // After the sidebar or header finishes animating, re-measure where the canvas
  // sits, so pointer positions line up exactly (see LAYOUT_SETTLED in App).
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  useEffect(() => {
    const onSettled = () => api.current?.refresh();
    window.addEventListener(LAYOUT_SETTLED, onSettled);
    return () => window.removeEventListener(LAYOUT_SETTLED, onSettled);
  }, []);

  return (
    <Excalidraw
      excalidrawAPI={(a) => (api.current = a)}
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
