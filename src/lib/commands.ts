import { duplicateCanvas, exportCanvasPng, revealCanvas } from "./canvasActions";
import { copyRealLibraryIntoDev } from "./devVariant";
import { quitApp } from "./quit";
import { exportAll, revealDataFolder } from "./exporter";
import { useApp } from "./store";
import { themeChoiceForCommand, useThemeChoice } from "./theme";

/**
 * App commands. The native menu (src-tauri/src/menu.rs) sends these ids, and the
 * keyboard handler below sends the same ids, so a shortcut works whether the
 * native menu or the web view sees the key first.
 */
export type CommandId =
  | "new-canvas"
  | "new-folder"
  | "next-canvas"
  | "prev-canvas"
  | "toggle-sidebar"
  | "focus-mode"
  | "save-now"
  | "jump"
  | "move-to"
  | "toggle-grid"
  | "import"
  | "next-space"
  | "prev-space"
  | "export-all"
  | "reveal-data"
  | "theme-light"
  | "theme-dark"
  | "theme-system"
  | "copy-real-into-dev"
  | "settings"
  | "new-space"
  | "quit"
  | "duplicate-canvas"
  | "show-in-finder"
  | "export-png"
  | "archive-canvas"
  | "delete-canvas"
  | `space-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;

let saveNow: () => Promise<void> = async () => {};
export const setSaveNowHandler = (fn: () => Promise<void>) => {
  saveNow = fn;
};
/** Write every pending edit (open canvas and library) to disk. */
export const flushPending = () => saveNow();

// When both the menu accelerator and the key event fire for one press, run it once.
const lastRun = new Map<string, number>();
const DEDUPE_MS = 150;

export function runCommand(id: string): void {
  const now = performance.now();
  if (now - (lastRun.get(id) ?? -Infinity) < DEDUPE_MS) return;
  lastRun.set(id, now);

  // Theme works even before the library has loaded.
  const themeChoice = themeChoiceForCommand(id);
  if (themeChoice) return useThemeChoice.getState().setChoice(themeChoice);

  if (id === "quit") return void quitApp(saveNow);

  const app = useApp.getState();
  if (!app.library) return;
  const openCanvasId = app.view === "canvas" ? app.library.lastCanvasBySpace[app.library.activeSpaceId] : undefined;
  if (id.startsWith("space-")) return app.selectSpaceByIndex(Number(id.slice(6)) - 1);
  switch (id) {
    case "new-canvas":
      return app.createCanvas();
    case "new-folder":
      return app.createFolder();
    case "next-canvas":
      return app.cycleCanvas(1);
    case "prev-canvas":
      return app.cycleCanvas(-1);
    case "toggle-sidebar":
      return app.toggleSidebar();
    case "focus-mode":
      return app.toggleFocusMode();
    case "jump":
      return app.jump ? app.closeJump() : app.openJump({ mode: "open" });
    case "move-to": {
      const canvasId = app.library.lastCanvasBySpace[app.library.activeSpaceId];
      if (canvasId) app.openJump({ mode: "move", nodeId: canvasId });
      return;
    }
    case "toggle-grid":
      return app.setView(app.view === "grid" ? "canvas" : "grid");
    case "import":
      return app.setImportOpen(true);
    case "export-all":
      void exportAll(saveNow);
      return;
    case "reveal-data":
      return revealDataFolder();
    case "copy-real-into-dev":
      void copyRealLibraryIntoDev(saveNow);
      return;
    case "next-space":
      return app.stepSpace(1);
    case "prev-space":
      return app.stepSpace(-1);
    case "save-now":
      void saveNow();
      return;
    case "settings":
      return app.setSettings(app.settings ? null : "general");
    case "new-space":
      return app.setSpaceEditor({ mode: "new" });
    case "duplicate-canvas":
      if (openCanvasId) void duplicateCanvas(openCanvasId);
      return;
    case "show-in-finder":
      if (openCanvasId) void revealCanvas(openCanvasId);
      return;
    case "export-png":
      if (openCanvasId) void exportCanvasPng(openCanvasId);
      return;
    case "archive-canvas":
      if (openCanvasId) app.archiveNode(openCanvasId);
      return;
    case "delete-canvas":
      if (openCanvasId) app.setConfirmDelete(openCanvasId);
      return;
  }
}

const isMac = navigator.userAgent.includes("Mac");

/** Map a key press to a command, or null to let Excalidraw have it. */
export function commandForKey(e: KeyboardEvent): CommandId | null {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const digit = /^Digit([1-9])$/.exec(e.code);

  if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && digit) return `space-${Number(digit[1]) as 1}`;
  if (e.ctrlKey && e.code === "Tab") return e.shiftKey ? "prev-canvas" : "next-canvas";
  if (isMac ? e.ctrlKey && e.metaKey && e.code === "KeyS" : e.ctrlKey && e.altKey && e.code === "KeyS")
    return "toggle-sidebar";
  // ⌘N is the main shortcut (File › New Canvas); ⌘T still works, as before.
  if (mod && !e.shiftKey && !e.altKey && (e.code === "KeyN" || e.code === "KeyT")) return "new-canvas";
  if (mod && e.shiftKey && e.code === "KeyN") return "new-folder";
  if (mod && e.shiftKey && e.code === "KeyF") return "focus-mode";
  if (mod && !e.shiftKey && !e.altKey && e.code === "KeyS") return "save-now";
  if (mod && !e.shiftKey && !e.altKey && e.code === "KeyO") return "jump";
  if (mod && e.shiftKey && e.code === "KeyM") return "move-to";
  if (mod && e.altKey && !e.shiftKey && (e.code === "ArrowRight" || e.code === "ArrowLeft"))
    return e.code === "ArrowRight" ? "next-space" : "prev-space";
  if (isMac ? e.ctrlKey && e.metaKey && e.code === "KeyG" : e.ctrlKey && e.altKey && e.code === "KeyG")
    return "toggle-grid";
  if (mod && !e.shiftKey && !e.altKey && e.code === "Comma") return "settings";
  if (mod && e.altKey && !e.shiftKey && e.code === "KeyR") return "show-in-finder";
  return null;
}
