import { useCallback } from "react";
import { deleteCopy } from "../lib/deleteCopy";
import { useApp } from "../lib/store";
import { ConfirmDialog, type AlertButton } from "./ConfirmDialog";

/**
 * The one delete confirmation, for canvases, folders and spaces alike, opened
 * by setConfirmDelete(id) from a right-click menu, the menu bar or the
 * Archive view. Where archiving is possible, Move to Archive is the default
 * (Return); Delete is never the default.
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
  const remove = () => (isSpace ? deleteSpace(id) : deleteNode(id));

  const buttons: AlertButton[] = copy.canArchive
    ? [
        {
          label: "Move to Archive",
          isDefault: true,
          onSelect: () => {
            archiveNode(id);
            close();
          },
        },
        { label: "Delete", destructive: true, onSelect: remove },
        { label: "Cancel", isCancel: true, onSelect: close },
      ]
    : [
        { label: isSpace ? "Delete Space" : "Delete", destructive: true, onSelect: remove },
        // Nothing softer to offer, so Return keeps things as they are.
        { label: "Cancel", isCancel: true, isDefault: true, onSelect: close },
      ];

  return <ConfirmDialog title={copy.title} body={copy.body} note={copy.note} buttons={buttons} />;
}
