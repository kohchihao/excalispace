import { invoke } from "@tauri-apps/api/core";
import { syncBeforeClosing } from "./sync";

/**
 * ⌘Q. The system's own Quit would end the app without closing the window
 * first, and lose what was drawn in the last half second. The Rust side quits
 * anyway after a few seconds, should this get stuck.
 */
export async function quitApp(flush: () => Promise<void>): Promise<void> {
  try {
    await flush();
    await syncBeforeClosing();
  } finally {
    await invoke("quit");
  }
}
