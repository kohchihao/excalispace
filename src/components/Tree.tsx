import { useState } from "react";
import { beginRowDrag, consumeDragClick, useDrag } from "../lib/drag";
import { useApp } from "../lib/store";
import { childrenOf, descendantsOf } from "../lib/tree";
import type { Id, LibraryNode } from "../lib/types";
import { CanvasIcon, ChevronIcon, DotsIcon, FolderIcon } from "./icons";
import { InlineInput } from "./InlineInput";
import { Menu, type MenuItem } from "./Menu";

interface MenuState {
  node: LibraryNode;
  x: number;
  y: number;
}

/** Folder and canvas tree for the active space. */
export function Tree({ spaceId, activeCanvasId }: { spaceId: Id; activeCanvasId: Id | undefined }) {
  const nodes = useApp((s) => s.library!.nodes);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const roots = childrenOf(nodes, spaceId, null);

  return (
    <div className="tree" role="tree">
      {roots.map((n) => (
        <TreeRow key={n.id} node={n} depth={0} activeCanvasId={activeCanvasId} onMenu={setMenu} />
      ))}
      {menu && <RowMenu state={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

interface RowProps {
  node: LibraryNode;
  depth: number;
  activeCanvasId: Id | undefined;
  onMenu(state: MenuState): void;
}

function TreeRow({ node, depth, activeCanvasId, onMenu }: RowProps) {
  const nodes = useApp((s) => s.library!.nodes);
  const editingId = useApp((s) => s.editingId);
  const confirmDeleteId = useApp((s) => s.confirmDeleteId);
  const focused = useApp((s) => s.focusFolder?.clicked === true && s.focusFolder.folderId === node.id);
  const dragging = useDrag((s) => s.dragId === node.id);
  const drop = useDrag((s) => (s.hover?.kind === "row" && s.hover.id === node.id ? s.hover.zone : null));
  const { openCanvas, toggleCollapsed, renameNode, setEditing, setConfirmDelete, deleteNode, setFocusFolder } =
    useApp.getState();

  const isFolder = node.kind === "folder";
  const open = isFolder && !node.collapsed;
  const children = isFolder ? childrenOf(nodes, node.spaceId, node.id) : [];
  const indent = { paddingLeft: 8 + depth * 14 };

  if (confirmDeleteId === node.id) {
    const inside = descendantsOf(nodes, node.id).length - 1;
    return (
      <div className="row confirm" style={indent}>
        <span className="confirm-text">
          Delete “{node.name}”{inside > 0 ? ` and ${inside} item${inside === 1 ? "" : "s"} inside` : ""}?
        </span>
        <button className="btn danger" onClick={() => deleteNode(node.id)}>
          Delete
        </button>
        <button className="btn" autoFocus onClick={() => setConfirmDelete(null)}>
          Cancel
        </button>
      </div>
    );
  }

  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onMenu({ node, x: e.clientX, y: e.clientY });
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
          <TreeRow key={c.id} node={c} depth={depth + 1} activeCanvasId={activeCanvasId} onMenu={onMenu} />
        ))}
    </>
  );
}

function RowMenu({ state, onClose }: { state: MenuState; onClose(): void }) {
  const { createCanvas, createFolder, setEditing, togglePinned, setConfirmDelete, archiveNode, openJump } =
    useApp.getState();
  const { node } = state;
  const items: MenuItem[] = [
    ...(node.kind === "folder"
      ? [
          { label: "New canvas inside", onSelect: () => createCanvas(node.id) },
          { label: "New folder inside", onSelect: () => createFolder(node.id) },
        ]
      : [{ label: node.pinned ? "Unpin" : "Pin", onSelect: () => togglePinned(node.id) }]),
    { label: "Rename", onSelect: () => setEditing(node.id) },
    { label: "Move to…", onSelect: () => openJump({ mode: "move", nodeId: node.id }) },
    { label: "Archive", onSelect: () => archiveNode(node.id) },
    { label: "Delete…", onSelect: () => setConfirmDelete(node.id), danger: true },
  ];
  return <Menu x={state.x} y={state.y} items={items} onClose={onClose} />;
}
