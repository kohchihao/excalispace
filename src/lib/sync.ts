import { flushSync } from "react-dom";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { flushScenes, isDrawing, settlePreviews, showLibraryItems } from "../components/CanvasView";
import { applyBatch, type SyncBatch } from "./applySync";
import { showNotice } from "./notice";
import { flushLibrary, flushLibraryItems, useApp } from "./store";
import type { Id, Library } from "./types";

/**
 * The web view's half of sync. The Rust side (src-tauri/src/sync) watches the
 * folder and offers what arrived; this brings it into the library, which only
 * the web view writes, and keeps the editor off a file while it is replaced.
 */

/** `Status` in src-tauri/src/sync/mod.rs. */
export interface SyncStatus {
  on: boolean;
  place: string;
  path: string;
  /** iCloud Drive is turned on for this Mac. */
  icloud: boolean;
  trouble: string | null;
  waiting: number;
  undrawn: Id[];
}

interface Counts {
  spaces: number;
  canvases: number;
}

/** What connecting to a folder would bring together: `Plan` in mod.rs. */
export interface SyncPlan {
  place: string;
  path: string;
  folder: Counts;
  here: Counts;
  starter: boolean;
}

export const useSync = create<SyncStatus>(() => ({
  on: false,
  place: "",
  path: "",
  icloud: false,
  trouble: null,
  waiting: 0,
  undrawn: [],
}));

const refresh = async () => useSync.setState(await invoke<SyncStatus>("sync_status"));

/** Called once, after the library has loaded. */
export async function startSync(): Promise<void> {
  if (!isTauri() || !useApp.getState().library) return;
  await listen<SyncStatus>("sync-status", (e) => useSync.setState(e.payload));
  await refresh();
  if (!useSync.getState().on) forgetDeletions();
  // Repeated every couple of seconds while something waits, so "not now" needs no timer here.
  await listen<Id[]>("sync-offer", (e) => void receive(e.payload));
}

/** Deletions are only noted for sync. Those from before it was on aren't passed on. */
function forgetDeletions() {
  useApp.setState((s) => (s.library?.deleted ? { library: { ...s.library, deleted: undefined } } : s));
}

/** The canvas the editor is showing. */
function openCanvas(): Id | undefined {
  const { library, view } = useApp.getState();
  return library && view === "canvas" ? library.lastCanvasBySpace[library.activeSpaceId] : undefined;
}

let receiving = false;

async function receive(affected: Id[]): Promise<void> {
  if (receiving) return;
  receiving = true;
  try {
    const open = openCanvas();
    const hold = open && affected.includes(open) ? [open] : [];
    if (hold.length > 0) {
      if (isDrawing()) return;
      // Save first: once the editor is gone, a failed save couldn't be tried again.
      if (!(await flushScenes()) || isDrawing()) return;
      flushSync(() => useApp.setState({ held: hold }));
    }
    await bringIn(hold);
  } catch (e) {
    console.error("Bringing in synced changes failed", e);
  } finally {
    useApp.setState({ held: [] });
    receiving = false;
  }
}

async function bringIn(held: Id[]): Promise<void> {
  if (!(await flushScenes())) return;
  await settlePreviews();
  const saved = await Promise.all([flushLibrary(), flushLibraryItems()]);
  if (!saved.every(Boolean)) return;
  const { library: asked, libraryItems } = useApp.getState();
  const batch = await invoke<SyncBatch | null>("sync_take");
  if (!batch || !asked) return;

  const { library, libraryItems: items } = useApp.getState();
  const open = openCanvas();
  const touchesOpen = [...batch.scenes.map((s) => s.id), ...batch.deletes, ...batch.starter].includes(open ?? "");
  // The user went on while this was read. Nothing was changed yet, and it is offered again.
  if (!library || (touchesOpen && !held.includes(open!)) || (batch.shapes && items !== libraryItems)) return;

  const applied = applyBatch(library, asked, batch);
  useApp.setState({ library: applied.library, held: batch.scenes.map((s) => s.id) });
  tellAbout(library, applied.library, batch, applied.copies, open);
  if (batch.shapes) {
    useApp.getState().setLibraryItems(batch.shapes);
    showLibraryItems(batch.shapes);
  }
  const written = await Promise.all([flushLibrary(), flushLibraryItems()]);
  if (!written.every(Boolean)) return;

  const replaced = await invoke<Id[]>("sync_commit", { seq: batch.seq, skipped: applied.skipped });
  await refresh();
  reloadThumbnails(replaced);
}

function tellAbout(before: Library, after: Library, batch: SyncBatch, copies: { id: Id; name: string }[], open?: Id) {
  const nameOf = (id: Id) => before.nodes.find((n) => n.id === id)?.name ?? "";
  if (open && batch.deletes.includes(open) && !after.nodes.some((n) => n.id === open)) {
    useApp.getState().setView("grid");
    showNotice({ text: `“${nameOf(open)}” was deleted on another Mac.` });
  }
  if (copies.length === 0) return;
  const [first] = copies;
  const text =
    copies.length === 1
      ? `“${nameOf(batch.scenes.find((s) => s.copyId === first.id)!.id)}” was changed on two Macs. Both versions are kept: this Mac's is “${first.name}”.`
      : `${copies.length} canvases were changed on two Macs. This Mac's versions are kept as copies.`;
  showNotice({ text, action: { label: "Show", run: () => useApp.getState().openCanvas(first.id) } }, 15_000);
}

/** Only previews that were looked at; the others load when they are first shown. */
function reloadThumbnails(ids: Id[]) {
  const shown = ids.filter((id) => id in useApp.getState().thumbnails);
  useApp.setState((s) => ({
    thumbnails: Object.fromEntries(Object.entries(s.thumbnails).filter(([id]) => !shown.includes(id))),
  }));
  for (const id of shown) useApp.getState().loadThumbnail(id);
}

/** One line on how sync is doing, for Settings. */
export function syncSummary(s: Pick<SyncStatus, "trouble" | "waiting" | "place">): string {
  if (s.trouble) return s.trouble;
  if (s.waiting > 0) return `Waiting for ${s.waiting} ${s.waiting === 1 ? "file" : "files"} from ${s.place}…`;
  return "Up to date";
}

/** Choose the folder in iCloud Drive, or ask for another. Null when the user cancelled. */
export const pickSyncFolder = (icloud: boolean) => invoke<SyncPlan | null>("sync_pick", { icloud });

/** Start syncing with the folder that was picked. */
export async function connectSync(): Promise<void> {
  forgetDeletions();
  const saved = await flushScenes();
  if (!saved || !(await flushLibrary()) || !(await flushLibraryItems())) throw new Error("Your library couldn't be saved.");
  await invoke("sync_connect");
  await refresh();
}

export async function stopSync(): Promise<void> {
  await invoke("sync_stop");
  await refresh();
}

export const revealSyncFolder = () =>
  void invoke("sync_reveal").catch((e) => showNotice({ text: String(e), tone: "error" }));

/** Give the last edits a moment to reach the folder. */
export async function syncBeforeClosing(): Promise<void> {
  if (isTauri() && useSync.getState().on) await invoke("sync_flush").catch(() => {});
}
