import { useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CanvasView, flushScenes } from "./components/CanvasView";
import { DeleteConfirm } from "./components/DeleteConfirm";
import { ContextMenuHost } from "./components/Menu";
import { EmptyState } from "./components/EmptyState";
import { SpaceEditor } from "./components/SpaceEditor";
import { Header } from "./components/Header";
import { Icon, SidebarIcon } from "./components/icons";
import { Sidebar } from "./components/Sidebar";
import { inkFor } from "./lib/color";
import { trackDocumentEdited } from "./lib/documentEdited";
import { commandForKey, runCommand, setSaveNowHandler } from "./lib/commands";
import { useDrag } from "./lib/drag";
import { hideNotice, useNotice } from "./lib/notice";
import { flushLibrary, flushLibraryItems, useApp } from "./lib/store";
import { startSync, syncBeforeClosing, useSync } from "./lib/sync";
import { isLayoutTransition, LAYOUT_SETTLED, layoutFor } from "./lib/layout";
import { initNativeTheme, useTheme } from "./lib/theme";
import { ArchiveView } from "./views/ArchiveView";
import { GridView } from "./views/GridView";
import { ImportDialog } from "./views/ImportDialog";
import { JumpBar } from "./views/JumpBar";
import { Settings } from "./views/Settings";
import { Welcome } from "./views/Welcome";
import { usePrefs } from "./lib/prefs";

const flushAll = async () => {
  await flushScenes();
  // After the drawings, which note in the library when they were edited.
  await Promise.all([flushLibrary(), flushLibraryItems()]);
};

export function App() {
  const library = useApp((s) => s.library);
  const loadError = useApp((s) => s.loadError);
  const sidebarHidden = useApp((s) => s.sidebarHidden);
  const focusMode = useApp((s) => s.focusMode);
  const view = useApp((s) => s.view);
  const held = useApp((s) => s.held);
  const undrawn = useSync((s) => s.undrawn);
  const place = useSync((s) => s.place);
  // View › Theme: Light, Dark, or follow the Mac (the default).
  const theme = useTheme();
  const tint = usePrefs((s) => s.tint);
  const darkCanvas = usePrefs((s) => s.darkCanvas);

  useEffect(() => {
    void useApp.getState().init().then(startSync);
    initNativeTheme();
    setSaveNowHandler(flushAll);

    // App shortcuts win over Excalidraw's for the few keys we use (capture phase).
    const onKey = (e: KeyboardEvent) => {
      const cmd = commandForKey(e);
      if (!cmd) return;
      // A confirmation dialog is up: leave its keys alone.
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      e.stopPropagation();
      runCommand(cmd);
    };
    window.addEventListener("keydown", onKey, true);

    // A window in the background greys its selection and default button, as on the Mac.
    const root = document.documentElement;
    const onFocus = () => root.classList.remove("window-inactive");
    const onBlur = () => root.classList.add("window-inactive");
    if (!document.hasFocus()) onBlur();
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);

    const cleanups: Array<() => void> = [
      () => window.removeEventListener("keydown", onKey, true),
      () => window.removeEventListener("focus", onFocus),
      () => window.removeEventListener("blur", onBlur),
      trackDocumentEdited(),
    ];
    if (isTauri()) {
      // Native menu items arrive as "menu" events carrying a command id.
      const unlisten = listen<string>("menu", (e) => runCommand(e.payload));
      // Write pending changes before the window closes.
      const unclose = getCurrentWindow().onCloseRequested(async () => {
        await flushAll();
        await syncBeforeClosing();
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
  useEffect(() => {
    document.documentElement.classList.toggle("no-tint", !tint);
  }, [tint]);

  if (loadError) return <div className="fatal">Couldn't open your library: {loadError}</div>;
  if (!library) return null;

  const { sidebarOpen, headerShown } = layoutFor(sidebarHidden, focusMode);
  const canvasId = library.lastCanvasBySpace[library.activeSpaceId];
  const canvas = library.nodes.find((n) => n.id === canvasId);
  const spaceColor = library.spaces.find((s) => s.id === library.activeSpaceId)?.color;
  const isMac = document.documentElement.classList.contains("is-mac");

  // The sidebar and header stay mounted and animate closed (styles.css, "Layout
  // animation"). The editor follows each frame through its own ResizeObserver;
  // once the animation ends it is told to re-measure, so its idea of where the
  // canvas sits on screen is exact.
  const onTransitionEnd = (e: React.TransitionEvent) => {
    const el = e.target as HTMLElement;
    if (isLayoutTransition(e.propertyName, el.className)) window.dispatchEvent(new Event(LAYOUT_SETTLED));
  };

  return (
    <div
      className={`app ${focusMode ? "focus" : ""} ${sidebarOpen ? "" : "no-sidebar"}`}
      style={{ ["--space-color" as string]: spaceColor, ["--space-ink" as string]: spaceColor ? inkFor(spaceColor) : undefined }}
      onTransitionEnd={onTransitionEnd}
    >
      {/* macOS: one sidebar button on the traffic-light row, in the same spot
          whether the sidebar is open or closed (src/lib/windowChrome.ts). */}
      {isMac && (
        <button
          className={`icon-btn window-toggle ${focusMode ? "hidden" : ""}`}
          inert={focusMode}
          aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
          title={sidebarOpen ? "Hide sidebar ⌃⌘S" : "Show sidebar ⌃⌘S"}
          onClick={() => useApp.getState().toggleSidebar()}
        >
          <SidebarIcon />
        </button>
      )}
      <div className={`sidebar-shell ${sidebarOpen ? "" : "closed"}`} inert={!sidebarOpen}>
        <Sidebar />
      </div>
      <main className="main">
        <div className={`header-shell ${headerShown ? "" : "closed"}`} inert={!headerShown}>
          <Header canvas={canvas} view={view} />
        </div>
        {/* On macOS the traffic lights sit over the content, so focus mode keeps a thin strip for them. */}
        {isMac && <div className={`focus-strip ${focusMode ? "open" : ""}`} data-tauri-drag-region />}
        {view === "grid" ? (
          <GridView />
        ) : view === "archive" ? (
          <ArchiveView />
        ) : (
          <div className="editor">
            {canvas && held.includes(canvas.id) ? null : canvas && undrawn.includes(canvas.id) ? (
              <EmptyState glyph="canvas" text={`The drawing is on its way from ${place}.`} />
            ) : canvas ? (
              <CanvasView key={canvas.id} canvasId={canvas.id} theme={darkCanvas ? theme : "light"} zen={focusMode} />
            ) : (
              <EmptySpace />
            )}
          </div>
        )}
      </main>
      <JumpBar />
      <ImportDialog />
      <DeleteConfirm />
      <SpaceEditor />
      <Settings />
      <Welcome />
      <ContextMenuHost />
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
    <div className="empty-state">
      <Icon name="canvas" size={40} className="empty-glyph" strokeWidth={1} />
      <p>This space has no canvases yet.</p>
      <div className="dialog-actions">
        <button className="btn" onClick={() => useApp.getState().setImportOpen(true)}>
          Import…
        </button>
        <button className="btn primary" onClick={() => useApp.getState().createCanvas(null)}>
          New Canvas
        </button>
      </div>
    </div>
  );
}
