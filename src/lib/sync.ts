import { flushSync } from "react-dom";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { drawnSince, flushScenes, isDrawing, settlePreviews, showLibraryItems } from "../components/CanvasView";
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
  const open = openCanvas();
  if (open && affected.includes(open) && isDrawing()) return;
  receiving = true;
  try {
    await bringIn();
  } catch (e) {
    console.error("Bringing in synced changes failed", e);
  } finally {
    useApp.setState({ held: [] });
    receiving = false;
  }
}

/** Take the editor off a canvas, unless someone is drawing or it can't be saved. */
async function holdEditor(id: Id): Promise<boolean> {
  if (isDrawing()) return false;
  // Save first: once the editor is gone, a failed save couldn't be tried again.
  if (!(await flushScenes()) || isDrawing() || openCanvas() !== id) return false;
  await settlePreviews();
  flushSync(() => useApp.setState({ held: [id] }));
  return true;
}

async function bringIn(): Promise<void> {
  if (!(await flushScenes())) return;
  await settlePreviews();
  // The library exactly as it is being saved: an edit made from here on is newer than the batch.
  const { library: asked, libraryItems } = useApp.getState();
  const askedAt = performance.now();
  const saved = await Promise.all([flushLibrary(), flushLibraryItems()]);
  if (!asked || !saved.every(Boolean)) return;
  const batch = await invoke<SyncBatch | null>("sync_take");
  if (!batch) return;

  let done = false;
  try {
    /** The canvas the editor must leave, if the batch replaces its drawing or opens another. */
    const touched = () => {
      const [library, open] = [useApp.getState().library!, openCanvas()];
      const applied = applyBatch(library, asked, batch);
      const leaves = !!open && applied.library.lastCanvasBySpace[applied.library.activeSpaceId] !== open;
      return { library, open, applied, leaves, editor: leaves || batch.scenes.some((s) => s.id === open) ? open : undefined };
    };
    const { editor } = touched();
    // The user went on while this was read. Nothing was changed yet, and it is offered again.
    if (editor && (drawnSince(askedAt) || !(await holdEditor(editor)) || drawnSince(askedAt))) return;
    // Again, as saving took a moment. From here to the new state nothing waits.
    const { library, open, applied, leaves, editor: now } = touched();
    if (now !== editor || (batch.shapes && useApp.getState().libraryItems !== libraryItems)) return;

    useApp.setState({ library: applied.library, held: batch.scenes.map((s) => s.id) });
    if (open && leaves && !batch.starter.includes(open)) tellItLeft(library, applied.library, open);
    tellAboutCopies(library, batch, applied.copies);
    if (batch.shapes) {
      useApp.getState().setLibraryItems(batch.shapes);
      showLibraryItems(batch.shapes);
    }
    const written = await Promise.all([flushLibrary(), flushLibraryItems()]);
    if (!written.every(Boolean)) return;

    done = true;
    const replaced = await invoke<Id[]>("sync_commit", { seq: batch.seq, skipped: applied.skipped });
    await refresh();
    reloadThumbnails(replaced);
  } finally {
    if (!done) await invoke("sync_cancel", { seq: batch.seq });
  }
}

const nameIn = (lib: Library, id: Id) => lib.nodes.find((n) => n.id === id)?.name ?? "";

/** The open canvas was deleted or archived elsewhere: show the grid, not some other canvas to draw on. */
function tellItLeft(before: Library, after: Library, id: Id) {
  const what = after.nodes.some((n) => n.id === id) ? "archived" : "deleted";
  useApp.getState().setView("grid");
  showNotice({ text: `“${nameIn(before, id)}” was ${what} on another Mac.` });
}

function tellAboutCopies(before: Library, batch: SyncBatch, copies: { id: Id; name: string }[]) {
  if (copies.length === 0) return;
  const [first] = copies;
  const text =
    copies.length === 1
      ? `“${nameIn(before, batch.scenes.find((s) => s.copyId === first.id)!.id)}” was changed on two Macs. Both versions are kept: this Mac's is “${first.name}”.`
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

/** Says so and returns true when a canvas's drawing hasn't arrived, so there is nothing to work on yet. */
export function isOnItsWay(id: Id): boolean {
  const { undrawn, place } = useSync.getState();
  if (!undrawn.includes(id)) return false;
  showNotice({ text: `This drawing is still on its way from ${place}. Try again once it is here.` });
  return true;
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
