import { useCallback } from "react";
import { deleteCopy } from "../lib/deleteCopy";
import { useApp } from "../lib/store";
import { ConfirmDialog } from "./ConfirmDialog";

/**
 * The one delete confirmation, for canvases, folders and spaces alike, opened
 * by setConfirmDelete(id) from a right-click menu or the Archive view.
 */
export function DeleteConfirm() {
  const id = useApp((s) => s.confirmDeleteId);
  const library = useApp((s) => s.library);
  const { setConfirmDelete, deleteNode, deleteSpace, archiveNode } = useApp.getState();
  const close = useCallback(() => setConfirmDelete(null), [setConfirmDelete]);

  if (!id || !library) return null;
  const copy = deleteCopy(library, id);
  if (!copy) return null;
  const isSpace = library.spaces.some((s) => s.id === id);

  return (
    <ConfirmDialog
      title={copy.title}
      body={copy.body}
      confirmLabel="Delete"
      danger
      alternative={
        copy.canArchive
          ? {
              label: "Archive instead",
              onSelect: () => {
                archiveNode(id);
                close();
              },
            }
          : undefined
      }
      onConfirm={() => (isSpace ? deleteSpace(id) : deleteNode(id))}
      onCancel={close}
    />
  );
}
