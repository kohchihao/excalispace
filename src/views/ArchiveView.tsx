import { useState } from "react";
import { useApp } from "../lib/store";
import { archivedRoots, descendantsOf } from "../lib/tree";
import type { Id } from "../lib/types";
import { CanvasIcon, FolderIcon } from "../components/icons";
import { relativeTime } from "../lib/time";

/**
 * Archived canvases and folders of the active space. Archiving hides an item
 * without deleting its file; restoring puts it back where it was (or at the
 * top level if its folder is gone).
 */
export function ArchiveView() {
  const library = useApp((s) => s.library!);
  const { restoreNode, deleteNode } = useApp.getState();
  const [confirmId, setConfirmId] = useState<Id | null>(null);
  const items = archivedRoots(library.nodes, library.activeSpaceId);

  if (items.length === 0) return <div className="page"><div className="empty">Nothing archived in this space.</div></div>;

  return (
    <div className="page">
      <p className="page-note">Archived items keep their files. Restore puts them back in the sidebar.</p>
      <div className="list">
        {items.map((n) => {
          const inside = descendantsOf(library.nodes, n.id).length - 1;
          return (
            <div key={n.id} className="list-row">
              <span className="row-icon">{n.kind === "folder" ? <FolderIcon /> : <CanvasIcon />}</span>
              <span className="list-name">{n.name}</span>
              <span className="list-sub">
                {inside > 0 ? `${inside} item${inside === 1 ? "" : "s"} inside · ` : ""}
                archived {relativeTime(n.archivedAt!).toLowerCase()}
              </span>
              {confirmId === n.id ? (
                <>
                  <span className="confirm-text">Delete for good?</span>
                  <button className="btn danger" onClick={() => deleteNode(n.id)}>
                    Delete
                  </button>
                  <button className="btn" autoFocus onClick={() => setConfirmId(null)}>
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button className="btn" onClick={() => restoreNode(n.id)}>
                    Restore
                  </button>
                  <button className="btn ghost-danger" onClick={() => setConfirmId(n.id)}>
                    Delete…
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
