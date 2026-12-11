import { useEffect, useSyncExternalStore } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CanvasView, flushScenes } from "./components/CanvasView";
import { Header } from "./components/Header";
import { Sidebar } from "./components/Sidebar";
import { commandForKey, runCommand, setSaveNowHandler } from "./lib/commands";
import { useDrag } from "./lib/drag";
import { hideNotice, useNotice } from "./lib/notice";
import { flushLibrary, useApp } from "./lib/store";
import { ArchiveView } from "./views/ArchiveView";
import { GridView } from "./views/GridView";
import { ImportDialog } from "./views/ImportDialog";
import { JumpBar } from "./views/JumpBar";

const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
const useSystemTheme = () =>
  useSyncExternalStore(
    (cb) => {
      darkQuery.addEventListener("change", cb);
      return () => darkQuery.removeEventListener("change", cb);
    },
    () => (darkQuery.matches ? "dark" : "light"),
  );

const flushAll = async () => {
  await Promise.all([flushScenes(), flushLibrary()]);
};

export function App() {
  const library = useApp((s) => s.library);
  const loadError = useApp((s) => s.loadError);
  const sidebarHidden = useApp((s) => s.sidebarHidden);
  const focusMode = useApp((s) => s.focusMode);
  const view = useApp((s) => s.view);
  const theme = useSystemTheme();

  useEffect(() => {
    void useApp.getState().init();
    setSaveNowHandler(flushAll);

    // App shortcuts win over Excalidraw's for the few keys we use (capture phase).
    const onKey = (e: KeyboardEvent) => {
      const cmd = commandForKey(e);
      if (!cmd) return;
      e.preventDefault();
      e.stopPropagation();
      runCommand(cmd);
    };
    window.addEventListener("keydown", onKey, true);

    const cleanups: Array<() => void> = [() => window.removeEventListener("keydown", onKey, true)];
    if (isTauri()) {
      // Native menu items arrive as "menu" events carrying a command id.
      const unlisten = listen<string>("menu", (e) => runCommand(e.payload));
      // Write pending changes before the window closes.
      const unclose = getCurrentWindow().onCloseRequested(async () => {
        await flushAll();
      });
      cleanups.push(() => void unlisten.then((f) => f()), () => void unclose.then((f) => f()));
    } else {
      window.addEventListener("beforeunload", () => void flushAll());
    }
    return () => cleanups.forEach((f) => f());
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  if (loadError) return <div className="fatal">Couldn't open your library: {loadError}</div>;
  if (!library) return null;

  const canvasId = library.lastCanvasBySpace[library.activeSpaceId];
  const canvas = library.nodes.find((n) => n.id === canvasId);
  const showSidebar = !sidebarHidden && !focusMode;
  const spaceColor = library.spaces.find((s) => s.id === library.activeSpaceId)?.color;

  return (
    <div className={`app ${focusMode ? "focus" : ""}`} style={{ ["--space-color" as string]: spaceColor }}>
      {showSidebar && <Sidebar />}
      <main className="main">
        {!focusMode && <Header canvas={canvas} view={view} />}
        {/* On macOS the traffic lights sit over the content, so focus mode keeps a thin strip for them. */}
        {focusMode && document.documentElement.classList.contains("is-mac") && (
          <div className="focus-strip" data-tauri-drag-region />
        )}
        {view === "grid" ? (
          <GridView />
        ) : view === "archive" ? (
          <ArchiveView />
        ) : (
          <div className="editor">
            {canvas ? (
              <CanvasView key={canvas.id} canvasId={canvas.id} theme={theme} zen={focusMode} />
            ) : (
              <EmptySpace />
            )}
          </div>
        )}
      </main>
      <JumpBar />
      <ImportDialog />
      <DragGhost />
      <NoticeBar />
    </div>
  );
}

function NoticeBar() {
  const notice = useNotice((s) => s.notice);
  if (!notice) return null;
  return (
    <div className={`notice ${notice.tone === "error" ? "error" : ""}`} role="status">
      <span>{notice.text}</span>
      {notice.action && (
        <button
          className="btn"
          onClick={() => {
            notice.action!.run();
            hideNotice();
          }}
        >
          {notice.action.label}
        </button>
      )}
      <button className="icon-btn" aria-label="Dismiss" onClick={hideNotice}>
        ×
      </button>
    </div>
  );
}

/** The name of the row being dragged, following the pointer. */
function DragGhost() {
  const drag = useDrag();
  const name = useApp((s) => s.library?.nodes.find((n) => n.id === drag.dragId)?.name);
  if (!drag.dragId || !name) return null;
  return (
    <div className="drag-ghost" style={{ left: drag.x + 12, top: drag.y + 8 }}>
      {name}
    </div>
  );
}

function EmptySpace() {
  return (
    <div className="empty-space">
      <p>This space has no canvases yet.</p>
      <div className="dialog-actions">
        <button className="btn primary" onClick={() => useApp.getState().createCanvas(null)}>
          New canvas
        </button>
        <button className="btn" onClick={() => useApp.getState().setImportOpen(true)}>
          Import…
        </button>
      </div>
    </div>
  );
}
