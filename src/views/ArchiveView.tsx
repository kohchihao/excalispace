import { useApp } from "../lib/store";
import { archivedRoots, descendantsOf } from "../lib/tree";
import { CanvasIcon, FolderIcon } from "../components/icons";
import { EmptyState } from "../components/EmptyState";
import { relativeTime } from "../lib/time";

/**
 * Archived canvases and folders of the active space. Archiving hides an item
 * without deleting its file; restoring puts it back where it was (or at the
 * top level if its folder is gone).
 */
export function ArchiveView() {
  const library = useApp((s) => s.library!);
  const { restoreNode, setConfirmDelete } = useApp.getState();
  const items = archivedRoots(library.nodes, library.activeSpaceId);

  if (items.length === 0)
    return (
      <EmptyState
        glyph="archive"
        text="Nothing archived in this space. Archived canvases keep their files and can come back any time."
        action={{ label: "Back to Canvas", onSelect: () => useApp.getState().setView("canvas") }}
      />
    );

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
              <button className="btn" onClick={() => restoreNode(n.id)}>
                Restore
              </button>
              <button className="btn ghost-danger" onClick={() => setConfirmDelete(n.id)}>
                Delete…
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
