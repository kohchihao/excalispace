import { invoke, isTauri } from "@tauri-apps/api/core";
import { useApp } from "./store";

/**
 * The Mac way to show unsaved work: a dot in the window's close button while
 * edits are waiting to be written (NSWindow.documentEdited). Elsewhere the
 * call does nothing.
 */
export function trackDocumentEdited(): () => void {
  if (!isTauri()) return () => {};
  let shown = false;
  return useApp.subscribe((s) => {
    const edited = s.saveState === "dirty" || s.saveState === "saving" || s.saveState === "error";
    if (edited === shown) return;
    shown = edited;
    void invoke("set_document_edited", { edited }).catch(() => {});
  });
}
