import { invoke, isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { exportPlan, exportSummary } from "./exportPlan";
import { showNotice } from "./notice";
import { useApp } from "./store";
import { useSync } from "./sync";

interface ExportResult {
  folder: string;
  exported: number;
  empty: number;
}

const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Copy every canvas, as plain .excalidraw files, into a new dated folder
 * inside a folder the user picks: Space / folder / … / Canvas.excalidraw.
 */
export async function exportAll(flush: () => Promise<void>) {
  const library = useApp.getState().library;
  if (!library) return;
  if (!isTauri()) {
    showNotice({ text: "Export works in the desktop app.", tone: "error" });
    return;
  }
  const dest = await open({ directory: true, title: "Export all canvases into…" });
  if (typeof dest !== "string") return;
  try {
    await flush();
    const entries = exportPlan(library);
    const { undrawn, place } = useSync.getState();
    const missing = entries.filter((e) => undrawn.includes(e.id)).length;
    const result = await invoke<ExportResult>("export_canvases", { dest, date: localDate(), entries });
    showNotice({
      text: exportSummary(result, missing, place),
      tone: missing > 0 ? "error" : "info",
      action: { label: "Show folder", run: () => void invoke("reveal_last_export") },
    });
  } catch (e) {
    showNotice({ text: `Export failed: ${String(e)}`, tone: "error" });
  }
}

export function revealDataFolder() {
  if (!isTauri()) return;
  invoke("reveal_data_folder").catch((e) => showNotice({ text: String(e), tone: "error" }));
}
