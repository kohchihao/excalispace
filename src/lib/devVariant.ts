import { invoke, isTauri } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { showNotice } from "./notice";

/**
 * Excalispace Dev (any `tauri dev` run, or a build from tauri.dev.conf.json)
 * keeps its own data folder and Keychain entry, so development never touches
 * the real library. The Rust side decides; see src-tauri/src/variant.rs.
 */
export type AppVariant = "release" | "dev";

export async function appVariant(): Promise<AppVariant> {
  if (!isTauri()) return "release";
  return (await invoke<string>("app_variant")) === "dev" ? "dev" : "release";
}

interface CopyResult {
  canvases: number;
  previous: string | null;
}

/** Canvas › Copy Real Library into Dev… (Dev builds only). One way: the real library is only read. */
export async function copyRealLibraryIntoDev(flush: () => Promise<void>) {
  if (!isTauri() || (await appVariant()) !== "dev") return;
  const ok = await ask(
    "This replaces everything in Excalispace Dev with a copy of your real library. Your real library isn't changed.\n\nThe Dev data you have now is kept in the “Excalispace Dev (before copy)” folder.",
    { title: "Copy real library into Dev?", kind: "warning", okLabel: "Copy", cancelLabel: "Cancel" },
  );
  if (!ok) return;
  try {
    await flush();
    await invoke<CopyResult>("copy_release_into_dev");
    // Start over on the copied files.
    window.location.reload();
  } catch (e) {
    showNotice({ text: `Couldn't copy the real library: ${String(e)}`, tone: "error" });
  }
}
