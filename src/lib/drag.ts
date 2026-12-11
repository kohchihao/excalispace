import { create } from "zustand";
import { useApp } from "./store";
import { dropTargetFor, zoneFor, type DropTarget, type DropZone } from "./tree";
import type { Id } from "./types";

/**
 * Dragging rows in the sidebar. Pointer events rather than HTML5 drag and drop:
 * the web views Tauri uses treat HTML5 drags differently (and Tauri's own file
 * drop handling can swallow them), while pointer events behave the same everywhere.
 *
 * Drop targets are found with elementFromPoint, using data attributes:
 *   [data-node-id]   a tree row (before / after / into a folder)
 *   [data-space-id]  a space chip (top level of that space)
 */

/** What the pointer is over, for drawing the drop line or highlight. */
export type Hover = { kind: "row"; id: Id; zone: DropZone } | { kind: "space"; id: Id };

interface DragState {
  dragId: Id | null;
  hover: Hover | null;
  x: number;
  y: number;
}

export const useDrag = create<DragState>(() => ({ dragId: null, hover: null, x: 0, y: 0 }));

const START_DISTANCE_PX = 4;
/** Set for one click after a drag ends, so the drop doesn't also open the row. */
let swallowClick = false;
export const consumeDragClick = () => {
  const was = swallowClick;
  swallowClick = false;
  return was;
};

function targetAt(dragId: Id, x: number, y: number): { hover: Hover; target: DropTarget } | null {
  const el = document.elementFromPoint(x, y);
  const nodes = useApp.getState().library?.nodes ?? [];

  const chip = el?.closest<HTMLElement>("[data-space-id]");
  if (chip) {
    const spaceId = chip.dataset.spaceId!;
    return { hover: { kind: "space", id: spaceId }, target: { spaceId, parentId: null } };
  }

  const row = el?.closest<HTMLElement>("[data-node-id]");
  if (!row) return null;
  const overId = row.dataset.nodeId!;
  const over = nodes.find((n) => n.id === overId);
  if (!over) return null;
  const rect = row.getBoundingClientRect();
  const zone = zoneFor(over.kind, (y - rect.top) / rect.height);
  const target = dropTargetFor(nodes, dragId, overId, zone);
  return target ? { hover: { kind: "row", id: overId, zone }, target } : null;
}

/** Start tracking a possible drag from a row. Call from onPointerDown. */
export function beginRowDrag(e: React.PointerEvent, id: Id): void {
  if (e.button !== 0 || (e.target as HTMLElement).closest("input, button")) return;
  const startX = e.clientX;
  const startY = e.clientY;
  let dragging = false;
  let target: DropTarget | null = null;

  const move = (ev: PointerEvent) => {
    if (!dragging) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < START_DISTANCE_PX) return;
      dragging = true;
      document.body.classList.add("dragging");
      window.getSelection()?.removeAllRanges();
    }
    const hit = targetAt(id, ev.clientX, ev.clientY);
    target = hit?.target ?? null;
    useDrag.setState({ dragId: id, hover: hit?.hover ?? null, x: ev.clientX, y: ev.clientY });
  };

  const finish = (drop: boolean) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("keydown", key, true);
    document.body.classList.remove("dragging");
    useDrag.setState({ dragId: null, hover: null });
    if (!dragging) return;
    swallowClick = true;
    setTimeout(() => (swallowClick = false), 0);
    if (drop && target) useApp.getState().moveNode(id, target);
  };
  const up = () => finish(true);
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape") return;
    ev.stopPropagation();
    finish(false);
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("keydown", key, true);
}
