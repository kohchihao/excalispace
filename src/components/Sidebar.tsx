import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { showContextMenu } from "../lib/contextMenu";
import { useDrag } from "../lib/drag";
import { canvasMenu, spaceMenu } from "../lib/nodeMenus";
import { scrollToReveal } from "../lib/spaces";
import { useApp } from "../lib/store";
import { createSwipeTracker } from "../lib/swipe";
import { useDrawingSearch } from "../lib/search";
import { ancestorsOf, isHidden, sortByOrder } from "../lib/tree";
import type { Library, Space } from "../lib/types";
import { EmptyState } from "./EmptyState";
import { Highlight } from "./Highlight";
import { ArchiveIcon, CanvasIcon, GridIcon, Icon, PlusIcon, SearchIcon, SidebarIcon } from "./icons";
import { InlineInput } from "./InlineInput";
import { SpaceGlyph } from "./SpaceGlyph";
import { Tree } from "./Tree";

const isMac = navigator.userAgent.includes("Mac");

/**
 * The sidebar, Arc style: search, pinned canvases as tiles, the space's tree,
 * then All canvases and Archive, and the row of spaces at the bottom.
 */
export function Sidebar() {
  const library = useApp((s) => s.library!);
  const search = useApp((s) => s.search);
  const view = useApp((s) => s.view);
  const editingId = useApp((s) => s.editingId);
  const { setSearch, createCanvas, createFolder, renameSpace, setEditing, toggleSidebar, setView } = useApp.getState();

  const space = library.spaces.find((s) => s.id === library.activeSpaceId)!;
  const activeCanvasId = view === "canvas" ? library.lastCanvasBySpace[space.id] : undefined;
  const liveCanvases = library.nodes.filter((n) => n.spaceId === space.id && n.kind === "canvas" && !isHidden(library.nodes, n.id)).length;
  const archivedCount = library.nodes.filter(
    (n) => n.spaceId === space.id && n.archivedAt && !(n.parentId && library.nodes.find((p) => p.id === n.parentId)?.archivedAt),
  ).length;
  const pinned = sortByOrder(
    library.nodes.filter((n) => n.spaceId === space.id && n.kind === "canvas" && n.pinned && !n.archivedAt),
  );
  const hasTree = library.nodes.some((n) => n.spaceId === space.id && !n.archivedAt);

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
          placeholder="Search"
          value={search}
          spellCheck={false}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setSearch("")}
        />
      </label>

      {pinned.length > 0 && !search && (
        <div className="pinned">
          {pinned.map((n) => (
            <button
              key={n.id}
              className={`pin ${n.id === activeCanvasId ? "active" : ""}`}
              title={n.name}
              onClick={() => useApp.getState().openCanvas(n.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                void showContextMenu(e, canvasMenu(n));
              }}
            >
              <CanvasIcon />
              <span>{n.name}</span>
            </button>
          ))}
        </div>
      )}

      {!search && (
        <div className="space-header">
          <SpaceGlyph space={space} size={18} filled />
          {editingId === space.id ? (
            <InlineInput initial={space.name} onCommit={(v) => renameSpace(space.id, v)} onCancel={() => setEditing(null)} />
          ) : (
            <span className="space-name" onDoubleClick={() => setEditing(space.id)} title="Double-click to rename">
              {space.name}
            </span>
          )}
          <button className="icon-btn" aria-label="New folder" title="New folder" onClick={() => createFolder()}>
            <Icon name="newfolder" />
          </button>
          <button
            className="icon-btn"
            aria-label="Space options"
            title="Space options"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              void showContextMenu({ clientX: r.left, clientY: r.bottom + 4 }, spaceMenu(space));
            }}
          >
            <Icon name="ellipsis" />
          </button>
        </div>
      )}

      {/* Clicking the empty space under the tree sends new canvases to the space root. */}
      <div className="scroll" onClick={(e) => e.target === e.currentTarget && useApp.getState().setFocusFolder(null)}>
        {search ? (
          <SearchResults library={library} query={search} activeCanvasId={activeCanvasId} />
        ) : hasTree ? (
          <>
            <Tree spaceId={space.id} activeCanvasId={activeCanvasId} />
            <button className="row new-row" onClick={() => createCanvas()}>
              <span className="chevron" />
              <span className="row-icon">
                <PlusIcon />
              </span>
              <span className="row-name">New canvas</span>
            </button>
          </>
        ) : (
          <EmptyState
            small
            glyph="canvas"
            text="This space has no canvases yet."
            action={{ label: "New Canvas", onSelect: () => createCanvas(null) }}
          />
        )}
      </div>

      <nav className="views">
        <button className={`row ${view === "grid" ? "active" : ""}`} onClick={() => setView(view === "grid" ? "canvas" : "grid")}>
          <span className="chevron" />
          <span className="row-icon">
            <GridIcon />
          </span>
          <span className="row-name">All canvases</span>
          {liveCanvases > 0 && <span className="row-count">{liveCanvases}</span>}
        </button>
        {(archivedCount > 0 || view === "archive") && (
          <button className={`row ${view === "archive" ? "active" : ""}`} onClick={() => setView(view === "archive" ? "canvas" : "archive")}>
            <span className="chevron" />
            <span className="row-icon">
              <ArchiveIcon />
            </span>
            <span className="row-name">Archive</span>
            {archivedCount > 0 && <span className="row-count">{archivedCount}</span>}
          </button>
        )}
      </nav>

      <SpaceBar library={library} />
    </aside>
  );
}

function SearchResults({ library, query, activeCanvasId }: { library: Library; query: string; activeCanvasId?: string }) {
  const { scope, inDrawings: lookInDrawings } = useApp((s) => s.searchOptions);
  const setSearchOptions = useApp((s) => s.setSearchOptions);
  const q = query.trim().toLowerCase();
  const inScope = (spaceId: string) => scope === "all" || spaceId === library.activeSpaceId;
  const byName = library.nodes.filter(
    (n) => inScope(n.spaceId) && n.kind === "canvas" && !isHidden(library.nodes, n.id) && n.name.toLowerCase().includes(q),
  );
  const named = new Set(byName.map((n) => n.id));
  const drawingHits = useDrawingSearch(lookInDrawings ? query : "");
  const inDrawings = drawingHits.filter((h) => {
    const node = library.nodes.find((n) => n.id === h.id);
    return !named.has(h.id) && node && inScope(node.spaceId);
  });
  const spaceName = (id: string) => library.spaces.find((sp) => sp.id === id)?.name;

  const open = (id: string) => {
    const { openCanvas, revealNode } = useApp.getState();
    openCanvas(id);
    revealNode(id);
  };

  const options = (
    <div className="search-options">
      <div className="segmented small">
        <button className={scope === "space" ? "on" : ""} onClick={() => setSearchOptions({ scope: "space" })}>
          This space
        </button>
        <button className={scope === "all" ? "on" : ""} onClick={() => setSearchOptions({ scope: "all" })}>
          All spaces
        </button>
      </div>
      <button
        className="search-toggle"
        title="Also look for words inside drawings"
        onClick={() => setSearchOptions({ inDrawings: !lookInDrawings })}
      >
        {lookInDrawings ? "Names and drawings" : "Names only"}
      </button>
    </div>
  );

  if (byName.length === 0 && inDrawings.length === 0)
    return (
      <>
        {options}
        <EmptyState
          small
          glyph="search"
          text={`No canvases ${scope === "space" ? "in this space " : ""}match “${query.trim()}”.`}
          action={scope === "space" ? { label: "Search All Spaces", onSelect: () => setSearchOptions({ scope: "all" }) } : undefined}
        />
      </>
    );
  return (
    <div className="tree">
      {options}
      {byName.map((n) => {
        const path = [
          ...(scope === "all" && n.spaceId !== library.activeSpaceId ? [spaceName(n.spaceId)] : []),
          ...ancestorsOf(library.nodes, n.id).map((a) => a.name),
        ].join(" › ");
        return (
          <div
            key={n.id}
            className={`row ${n.id === activeCanvasId ? "active" : ""}`}
            style={{ paddingLeft: 8 }}
            onClick={() => open(n.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              void showContextMenu(e, canvasMenu(n));
            }}
          >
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
        return (
          <div key={h.id} className="row hit-row" style={{ paddingLeft: 8 }} onClick={() => open(h.id)}>
            <span className="chevron" />
            <span className="row-icon">
              <CanvasIcon />
            </span>
            <span className="hit-text">
              <span className="row-name">
                {node.name}
                {node.spaceId !== library.activeSpaceId && <span className="row-path"> {spaceName(node.spaceId)}</span>}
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
  const dropSpace = useDrag((s) => (s.hover?.kind === "space" ? s.hover.id : null));
  const { selectSpace, setEditing, setSpaceEditor } = useApp.getState();
  const spaces = sortByOrder(library.spaces);

  return (
    <div className="spacebar">
      <SpaceChips activeSpaceId={library.activeSpaceId} count={spaces.length}>
        {spaces.map((s: Space, i) => (
          <button
            key={s.id}
            className={`chip ${s.id === library.activeSpaceId ? "active" : ""} ${dropSpace === s.id ? "drop-into" : ""}`}
            data-space-id={s.id}
            style={{ ["--chip" as string]: s.color }}
            title={i < 9 ? `${s.name}  ⌃${i + 1}` : s.name}
            aria-label={s.name}
            onClick={() => selectSpace(s.id)}
            onDoubleClick={() => setEditing(s.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              void showContextMenu(e, spaceMenu(s));
            }}
          >
            <SpaceGlyph space={s} size={16} bare />
          </button>
        ))}
      </SpaceChips>
      <span className="spacebar-gap" />
      <button className="chip add" aria-label="New space" title="New space" onClick={() => setSpaceEditor({ mode: "new" })}>
        <PlusIcon />
      </button>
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
