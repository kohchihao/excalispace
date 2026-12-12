import { useApp } from "../lib/store";
import { ancestorsOf } from "../lib/tree";
import type { MainView } from "../lib/store";
import type { LibraryNode } from "../lib/types";
import { exportCanvasPng } from "../lib/canvasActions";
import { showContextMenu } from "../lib/contextMenu";
import { canvasMenu } from "../lib/nodeMenus";
import { Icon, SidebarIcon } from "./icons";

const isMac = navigator.userAgent.includes("Mac");

const VIEW_TITLE: Record<MainView, string> = { canvas: "", grid: "All canvases", archive: "Archive" };

/* Saving is silent, as in a Mac document: the close button shows a dot while
   there are unsaved edits (src/lib/documentEdited.ts). Only a failure is shown. */

/** Strip above the canvas: the title (Space › Folder › Canvas). Also the window's drag area. */
export function Header({ canvas, view }: { canvas: LibraryNode | undefined; view: MainView }) {
  const library = useApp((s) => s.library!);
  const saveState = useApp((s) => s.saveState);
  const sidebarHidden = useApp((s) => s.sidebarHidden);
  const space = library.spaces.find((s) => s.id === library.activeSpaceId)!;
  const folders = canvas && view === "canvas" ? ancestorsOf(library.nodes, canvas.id) : [];
  // With no canvas open the space name alone is the title.
  const emptyCanvas = view === "canvas" && !canvas;
  const crumbs = emptyCanvas ? [] : [space.name, ...folders.map((f) => f.name)];
  const current = emptyCanvas ? space.name : view === "canvas" ? canvas!.name : VIEW_TITLE[view];

  return (
    <header className={`header ${sidebarHidden ? "no-sidebar" : ""}`} data-tauri-drag-region>
      {sidebarHidden && !isMac && (
        <button className="icon-btn" aria-label="Show sidebar" onClick={() => useApp.getState().toggleSidebar()}>
          <SidebarIcon />
        </button>
      )}
      <nav className="crumbs" data-tauri-drag-region>
        {crumbs.map((c, i) => (
          <span key={i} className="crumb" data-tauri-drag-region>
            {c}
            <span className="sep">
              <Icon name="chevR" size={11} strokeWidth={1.6} />
            </span>
          </span>
        ))}
        <span className="crumb current" data-tauri-drag-region>
          {current}
        </span>
      </nav>
      {saveState === "error" && (
        <span className="save-state error" data-tauri-drag-region>
          Couldn't save
        </span>
      )}
      {view === "canvas" && canvas && (
        <div className="header-tools">
          <button className="icon-btn" aria-label="Export as PNG" title="Export as PNG…" onClick={() => void exportCanvasPng(canvas.id)}>
            <Icon name="share" size={17} />
          </button>
          <button
            className="icon-btn"
            aria-label="More"
            title="More"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              void showContextMenu({ clientX: r.left, clientY: r.bottom + 4 }, canvasMenu(canvas));
            }}
          >
            <Icon name="ellipsis" size={17} />
          </button>
        </div>
      )}
    </header>
  );
}
