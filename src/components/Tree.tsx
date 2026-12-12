import { beginRowDrag, consumeDragClick, useDrag } from "../lib/drag";
import { useApp } from "../lib/store";
import { childrenOf } from "../lib/tree";
import type { Id, LibraryNode } from "../lib/types";
import { CanvasIcon, ChevronIcon, DotsIcon, FolderIcon } from "./icons";
import { showContextMenu } from "../lib/contextMenu";
import { nodeMenu } from "../lib/nodeMenus";
import { InlineInput } from "./InlineInput";

/** Folder and canvas tree for the active space. */
export function Tree({ spaceId, activeCanvasId }: { spaceId: Id; activeCanvasId: Id | undefined }) {
  const nodes = useApp((s) => s.library!.nodes);
  const roots = childrenOf(nodes, spaceId, null);

  return (
    <div className="tree" role="tree">
      {roots.map((n) => (
        <TreeRow key={n.id} node={n} depth={0} activeCanvasId={activeCanvasId} />
      ))}
    </div>
  );
}

interface RowProps {
  node: LibraryNode;
  depth: number;
  activeCanvasId: Id | undefined;
}

function TreeRow({ node, depth, activeCanvasId }: RowProps) {
  const nodes = useApp((s) => s.library!.nodes);
  const editingId = useApp((s) => s.editingId);
  const focused = useApp((s) => s.focusFolder?.clicked === true && s.focusFolder.folderId === node.id);
  const dragging = useDrag((s) => s.dragId === node.id);
  const drop = useDrag((s) => (s.hover?.kind === "row" && s.hover.id === node.id ? s.hover.zone : null));
  const { openCanvas, toggleCollapsed, renameNode, setEditing, setFocusFolder } =
    useApp.getState();

  const isFolder = node.kind === "folder";
  const open = isFolder && !node.collapsed;
  const children = isFolder ? childrenOf(nodes, node.spaceId, node.id) : [];
  const indent = { paddingLeft: 8 + depth * 14 };

  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    void showContextMenu(e, nodeMenu(node));
  };

  return (
    <>
      <div
        role="treeitem"
        aria-expanded={isFolder ? open : undefined}
        aria-selected={node.id === activeCanvasId}
        className={`row ${node.id === activeCanvasId ? "active" : ""} ${focused ? "focused" : ""} ${dragging ? "drag-source" : ""} ${drop ? `drop-${drop}` : ""}`}
        style={indent}
        data-node-id={node.id}
        onPointerDown={(e) => beginRowDrag(e, node.id)}
        onClick={() => {
          if (consumeDragClick()) return;
          if (isFolder) {
            // Clicking a folder also makes it where new canvases go.
            setFocusFolder(node.id);
            toggleCollapsed(node.id);
          } else openCanvas(node.id);
        }}
        onDoubleClick={() => setEditing(node.id)}
        onContextMenu={openMenu}
      >
        <span className="chevron">{isFolder && <ChevronIcon open={open} />}</span>
        <span className="row-icon">{isFolder ? <FolderIcon /> : <CanvasIcon />}</span>
        {editingId === node.id ? (
          <InlineInput initial={node.name} onCommit={(v) => renameNode(node.id, v)} onCancel={() => setEditing(null)} />
        ) : (
          <span className="row-name">{node.name}</span>
        )}
        {isFolder && !open && children.length > 0 && <span className="row-count">{children.length}</span>}
        <button className="row-more" aria-label="More" onClick={openMenu}>
          <DotsIcon />
        </button>
      </div>
      {open &&
        children.map((c) => (
          <TreeRow key={c.id} node={c} depth={depth + 1} activeCanvasId={activeCanvasId} />
        ))}
    </>
  );
}
