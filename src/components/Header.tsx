import { useApp } from "../lib/store";
import { ancestorsOf } from "../lib/tree";
import type { MainView } from "../lib/store";
import type { LibraryNode } from "../lib/types";
import { SidebarIcon } from "./icons";

const isMac = navigator.userAgent.includes("Mac");

const VIEW_TITLE: Record<MainView, string> = { canvas: "", grid: "All canvases", archive: "Archive" };

const SAVE_LABEL = { idle: "", saving: "Saving…", saved: "Saved to disk", error: "Couldn't save" } as const;

/** Strip above the canvas: breadcrumb and save status. Also the window's drag area. */
export function Header({ canvas, view }: { canvas: LibraryNode | undefined; view: MainView }) {
  const library = useApp((s) => s.library!);
  const saveState = useApp((s) => s.saveState);
  const sidebarHidden = useApp((s) => s.sidebarHidden);
  const space = library.spaces.find((s) => s.id === library.activeSpaceId)!;
  const folders = canvas && view === "canvas" ? ancestorsOf(library.nodes, canvas.id) : [];
  const crumbs = [space.name, ...folders.map((f) => f.name)];
  const current = view === "canvas" ? (canvas?.name ?? "No canvas") : VIEW_TITLE[view];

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
            <span className="sep">/</span>
          </span>
        ))}
        <span className="crumb current" data-tauri-drag-region>
          {current}
        </span>
      </nav>
      <span className={`save-state ${saveState}`} data-tauri-drag-region>
        {SAVE_LABEL[saveState]}
      </span>
    </header>
  );
}
