import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useDrag } from "../lib/drag";
import { scrollToReveal } from "../lib/spaces";
import { useApp } from "../lib/store";
import { createSwipeTracker } from "../lib/swipe";
import { useDrawingSearch } from "../lib/search";
import { ancestorsOf, isHidden, sortByOrder } from "../lib/tree";
import type { Library, Space } from "../lib/types";
import { ColorPicker } from "./ColorPicker";
import { ArchiveIcon, CanvasIcon, GridIcon, ImportIcon, PlusIcon, SearchIcon, SidebarIcon } from "./icons";
import { Highlight } from "./Highlight";
import { InlineInput } from "./InlineInput";
import { Menu } from "./Menu";
import { Tree } from "./Tree";

const isMac = navigator.userAgent.includes("Mac");
const mod = isMac ? "⌘" : "Ctrl+";

export function Sidebar() {
  const library = useApp((s) => s.library!);
  const search = useApp((s) => s.search);
  const view = useApp((s) => s.view);
  const editingId = useApp((s) => s.editingId);
  const { setSearch, createCanvas, createFolder, renameSpace, setEditing, toggleSidebar, setView } = useApp.getState();

  const space = library.spaces.find((s) => s.id === library.activeSpaceId)!;
  const activeCanvasId = library.lastCanvasBySpace[space.id];
  const archivedCount = library.nodes.filter(
    (n) => n.spaceId === space.id && n.archivedAt && !(n.parentId && library.nodes.find((p) => p.id === n.parentId)?.archivedAt),
  ).length;
  const pinned = sortByOrder(
    library.nodes.filter((n) => n.spaceId === space.id && n.kind === "canvas" && n.pinned && !n.archivedAt),
  );

  // Two-finger swipe left or right anywhere on the sidebar changes space, as in Arc.
  const swipe = useMemo(() => createSwipeTracker(), []);
  const onWheel = (e: React.WheelEvent) => {
    const step = swipe(e.deltaX, e.deltaY, e.timeStamp);
    if (step !== 0) useApp.getState().stepSpace(step);
  };

  return (
    <aside className="sidebar" onWheel={onWheel}>
      <div className="titlebar" data-tauri-drag-region>
        <span className="dev-badge" title="Excalispace Dev: its own data, separate from your real library">
          DEV
        </span>
        {/* On macOS the button sits on the traffic-light row instead (App). */}
        {!isMac && (
          <button className="icon-btn" aria-label="Hide sidebar" title="Hide sidebar" onClick={toggleSidebar}>
            <SidebarIcon />
          </button>
        )}
      </div>

      <label className="search">
        <SearchIcon />
        <input
          placeholder="Search canvases"
          value={search}
          spellCheck={false}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setSearch("")}
        />
      </label>

      <nav className="views">
        <button className={`row ${view === "grid" ? "active" : ""}`} onClick={() => setView(view === "grid" ? "canvas" : "grid")}>
          <span className="row-icon">
            <GridIcon />
          </span>
          <span className="row-name">All canvases</span>
          <kbd>{isMac ? "⌃⌘G" : "Ctrl+Alt+G"}</kbd>
        </button>
        <button className="row" onClick={() => useApp.getState().setImportOpen(true)}>
          <span className="row-icon">
            <ImportIcon />
          </span>
          <span className="row-name">Import…</span>
        </button>
      </nav>

      {pinned.length > 0 && !search && (
        <div className="pinned">
          {pinned.map((n) => (
            <button
              key={n.id}
              className={`pin ${n.id === activeCanvasId ? "active" : ""}`}
              title={n.name}
              onClick={() => useApp.getState().openCanvas(n.id)}
            >
              <CanvasIcon />
              <span>{n.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className="space-header">
        {editingId === space.id ? (
          <InlineInput initial={space.name} onCommit={(v) => renameSpace(space.id, v)} onCancel={() => setEditing(null)} />
        ) : (
          <span className="space-name" onDoubleClick={() => setEditing(space.id)} title="Double-click to rename">
            {space.name}
          </span>
        )}
        <button className="icon-btn" aria-label="New folder" title={`New folder ⇧${mod}N`} onClick={() => createFolder()}>
          <FolderPlus />
        </button>
      </div>

      {/* Clicking the empty space under the tree sends new canvases to the space root. */}
      <div className="scroll" onClick={(e) => e.target === e.currentTarget && useApp.getState().setFocusFolder(null)}>
        {search ? (
          <SearchResults library={library} query={search} activeCanvasId={activeCanvasId} />
        ) : (
          <Tree spaceId={space.id} activeCanvasId={activeCanvasId} />
        )}
        <button className="row new-row" onClick={() => createCanvas()}>
          <span className="chevron" />
          <span className="row-icon">
            <PlusIcon />
          </span>
          <span className="row-name">New canvas</span>
          <kbd>{mod}N</kbd>
        </button>
      </div>

      {archivedCount > 0 && (
        <button className={`row archive-row ${view === "archive" ? "active" : ""}`} onClick={() => setView(view === "archive" ? "canvas" : "archive")}>
          <span className="row-icon">
            <ArchiveIcon />
          </span>
          <span className="row-name">Archive</span>
          <span className="row-count">{archivedCount}</span>
        </button>
      )}

      <SpaceBar library={library} />
    </aside>
  );
}

const FolderPlus = () => (
  <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round">
    <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
    <path d="M8 7v4M6 9h4" />
  </svg>
);

function SearchResults({ library, query, activeCanvasId }: { library: Library; query: string; activeCanvasId?: string }) {
  const q = query.trim().toLowerCase();
  const byName = library.nodes.filter(
    (n) => n.spaceId === library.activeSpaceId && n.kind === "canvas" && !isHidden(library.nodes, n.id) && n.name.toLowerCase().includes(q),
  );
  const named = new Set(byName.map((n) => n.id));
  const inDrawings = useDrawingSearch(query).filter((h) => !named.has(h.id));

  const open = (id: string) => {
    const { openCanvas, revealNode } = useApp.getState();
    openCanvas(id);
    revealNode(id);
  };

  if (byName.length === 0 && inDrawings.length === 0)
    return <div className="empty">No canvases match “{query}”</div>;
  return (
    <div className="tree">
      {byName.map((n) => {
        const path = ancestorsOf(library.nodes, n.id).map((a) => a.name).join(" / ");
        return (
          <div key={n.id} className={`row ${n.id === activeCanvasId ? "active" : ""}`} style={{ paddingLeft: 8 }} onClick={() => open(n.id)}>
            <span className="chevron" />
            <span className="row-icon">
              <CanvasIcon />
            </span>
            <span className="row-name">{n.name}</span>
            {path && <span className="row-path">{path}</span>}
          </div>
        );
      })}
      {inDrawings.length > 0 && <div className="search-section">In drawings</div>}
      {inDrawings.map((h) => {
        const node = library.nodes.find((n) => n.id === h.id)!;
        const space = library.spaces.find((sp) => sp.id === node.spaceId);
        return (
          <div key={h.id} className="row hit-row" style={{ paddingLeft: 8 }} onClick={() => open(h.id)}>
            <span className="chevron" />
            <span className="row-icon">
              <CanvasIcon />
            </span>
            <span className="hit-text">
              <span className="row-name">
                {node.name}
                {space && space.id !== library.activeSpaceId && <span className="row-path"> {space.name}</span>}
              </span>
              <Highlight text={h.snippet} query={q} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

function SpaceBar({ library }: { library: Library }) {
  const confirmDeleteId = useApp((s) => s.confirmDeleteId);
  const dropSpace = useDrag((s) => (s.hover?.kind === "space" ? s.hover.id : null));
  const { selectSpace, createSpace, setEditing, setConfirmDelete, deleteSpace, setSpaceColor } = useApp.getState();
  const [menu, setMenu] = useState<{ space: Space; x: number; y: number } | null>(null);
  const [picker, setPicker] = useState<{ space: Space; x: number; y: number } | null>(null);
  const spaces = sortByOrder(library.spaces);
  const doomed = spaces.find((s) => s.id === confirmDeleteId);

  if (doomed) {
    const count = library.nodes.filter((n) => n.spaceId === doomed.id && n.kind === "canvas").length;
    return (
      <div className="spacebar confirm">
        <span className="confirm-text">
          Delete space “{doomed.name}” and its {count} canvas{count === 1 ? "" : "es"}?
        </span>
        <button className="btn danger" onClick={() => deleteSpace(doomed.id)}>
          Delete
        </button>
        <button className="btn" autoFocus onClick={() => setConfirmDelete(null)}>
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="spacebar">
      <SpaceChips activeSpaceId={library.activeSpaceId} count={spaces.length}>
        {spaces.map((s, i) => (
          <button
            key={s.id}
            className={`chip ${s.id === library.activeSpaceId ? "active" : ""} ${dropSpace === s.id ? "drop-into" : ""}`}
            data-space-id={s.id}
            style={{ ["--chip" as string]: s.color }}
            title={i < 9 ? `${s.name}  ⌃${i + 1}` : s.name}
            onClick={() => selectSpace(s.id)}
            onDoubleClick={() => setEditing(s.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ space: s, x: e.clientX, y: e.clientY });
            }}
          >
            {s.icon}
          </button>
        ))}
      </SpaceChips>
      <button className="chip add" aria-label="New space" title="New space" onClick={createSpace}>
        <PlusIcon />
      </button>
      {menu && (
        <Menu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            {
              label: "Rename",
              onSelect: () => {
                selectSpace(menu.space.id);
                setEditing(menu.space.id);
              },
            },
            { label: "Change colour…", onSelect: () => setPicker(menu) },
            ...(spaces.length > 1
              ? [{ label: "Delete space…", danger: true, onSelect: () => setConfirmDelete(menu.space.id) }]
              : []),
          ]}
        />
      )}
      {picker && (
        <ColorPicker
          x={picker.x}
          y={picker.y}
          current={library.spaces.find((s) => s.id === picker.space.id)?.color ?? picker.space.color}
          onPick={(color) => setSpaceColor(picker.space.id, color)}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}

/**
 * The row of space chips: one line that scrolls sideways (no wrapping), with
 * faded edges when there are more chips out of view. The active chip is
 * scrolled into view whenever the space changes (⌃1-9, ⌥⌘←/→, swipe, a new space).
 */
function SpaceChips({ activeSpaceId, count, children }: { activeSpaceId: string; count: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current!;
    const update = () =>
      setEdges({ left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
    // Over the row, the wheel scrolls the row. A vertical wheel moves it sideways.
    // Stopping the event here keeps the sidebar's two-finger "swipe to change
    // space" from also firing while you scroll the chips. When the chips all
    // fit, the event passes through and the swipe works as before.
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      e.stopPropagation();
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    const resize = new ResizeObserver(update);
    resize.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      el.removeEventListener("wheel", onWheel);
      resize.disconnect();
    };
  }, [count]);

  useLayoutEffect(() => {
    const el = ref.current;
    const chip = el?.querySelector<HTMLElement>(`[data-space-id="${CSS.escape(activeSpaceId)}"]`);
    if (!el || !chip) return;
    const itemLeft = chip.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    const left = scrollToReveal(el.scrollLeft, el.clientWidth, itemLeft, chip.offsetWidth);
    if (left !== el.scrollLeft) el.scrollTo({ left, behavior: "smooth" });
  }, [activeSpaceId, count]);

  return (
    <div ref={ref} className={`space-chips ${edges.left ? "more-left" : ""} ${edges.right ? "more-right" : ""}`}>
      {children}
    </div>
  );
}
