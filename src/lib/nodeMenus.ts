/**
 * The right-click menus for canvases, folders and spaces, as entries for
 * showContextMenu (native menus in the app). Shortcuts shown here are the
 * menu bar's, so the two always agree.
 */
import { duplicateCanvas, exportCanvasPng, revealCanvas } from "./canvasActions";
import { SEPARATOR, type MenuEntry } from "./contextMenu";
import { useApp } from "./store";
import { sortByOrder } from "./tree";
import type { LibraryNode, Space } from "./types";

function moveToSpaceEntries(node: LibraryNode): MenuEntry[] {
  const { library, moveNode } = useApp.getState();
  if (!library) return [];
  const others = sortByOrder(library.spaces).filter((s) => s.id !== node.spaceId);
  if (others.length === 0) return [];
  return [
    {
      label: "Move to Space",
      submenu: others.map((s) => ({ label: s.name, onSelect: () => moveNode(node.id, { spaceId: s.id, parentId: null }) })),
    },
  ];
}

export function canvasMenu(node: LibraryNode): MenuEntry[] {
  const app = useApp.getState();
  return [
    { label: "Open", onSelect: () => app.openCanvas(node.id) },
    { label: "Open in Focus Mode", onSelect: () => app.openInFocus(node.id) },
    SEPARATOR,
    { label: "Rename", onSelect: () => app.setEditing(node.id) },
    { label: "Duplicate", onSelect: () => void duplicateCanvas(node.id) },
    { label: node.pinned ? "Unpin" : "Pin", onSelect: () => app.togglePinned(node.id) },
    SEPARATOR,
    { label: "Move to…", shortcut: "CmdOrCtrl+Shift+M", onSelect: () => app.openJump({ mode: "move", nodeId: node.id }) },
    ...moveToSpaceEntries(node),
    SEPARATOR,
    { label: isMac() ? "Show in Finder" : "Show in Folder", shortcut: "Alt+CmdOrCtrl+R", onSelect: () => void revealCanvas(node.id) },
    { label: "Export as PNG…", onSelect: () => void exportCanvasPng(node.id) },
    SEPARATOR,
    { label: "Move to Archive", onSelect: () => app.archiveNode(node.id) },
    { label: "Delete…", danger: true, onSelect: () => app.setConfirmDelete(node.id) },
  ];
}

export function folderMenu(node: LibraryNode): MenuEntry[] {
  const app = useApp.getState();
  return [
    { label: "New Canvas Inside", onSelect: () => app.createCanvas(node.id) },
    { label: "New Folder Inside", onSelect: () => app.createFolder(node.id) },
    SEPARATOR,
    { label: "Rename", onSelect: () => app.setEditing(node.id) },
    { label: "Move to…", shortcut: "CmdOrCtrl+Shift+M", onSelect: () => app.openJump({ mode: "move", nodeId: node.id }) },
    ...moveToSpaceEntries(node),
    SEPARATOR,
    { label: "Move to Archive", onSelect: () => app.archiveNode(node.id) },
    { label: "Delete…", danger: true, onSelect: () => app.setConfirmDelete(node.id) },
  ];
}

export const nodeMenu = (node: LibraryNode) => (node.kind === "folder" ? folderMenu(node) : canvasMenu(node));

export function spaceMenu(space: Space): MenuEntry[] {
  const app = useApp.getState();
  const spaces = sortByOrder(app.library?.spaces ?? []);
  const at = spaces.findIndex((s) => s.id === space.id);
  return [
    { label: "Edit Space…", onSelect: () => app.setSpaceEditor({ mode: "edit", spaceId: space.id }) },
    {
      label: "Rename",
      onSelect: () => {
        app.selectSpace(space.id);
        app.setEditing(space.id);
      },
    },
    SEPARATOR,
    { label: "Move Left", disabled: at <= 0, onSelect: () => app.moveSpace(space.id, -1) },
    { label: "Move Right", disabled: at === spaces.length - 1, onSelect: () => app.moveSpace(space.id, 1) },
    SEPARATOR,
    { label: "Delete Space…", danger: true, disabled: spaces.length <= 1, onSelect: () => app.setConfirmDelete(space.id) },
  ];
}

const isMac = () => navigator.userAgent.includes("Mac");
