/**
 * Right-click menus. In the app they are real system menus (NSMenu on macOS),
 * so they get the blur, submenus, key navigation and type-to-select. In a
 * plain browser (`npm run dev`) the same entries show in a small HTML menu.
 */
import { isTauri } from "@tauri-apps/api/core";
import { create } from "zustand";

export type MenuEntry =
  | {
      label: string;
      onSelect(): void;
      /** Tauri accelerator, e.g. "CmdOrCtrl+Shift+M". Shown as a hint. */
      shortcut?: string;
      disabled?: boolean;
      checked?: boolean;
      danger?: boolean;
    }
  | { label: string; submenu: MenuEntry[]; disabled?: boolean }
  | { separator: true };

export const SEPARATOR: MenuEntry = { separator: true };

const isMac = typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");

/** "CmdOrCtrl+Shift+M" → "⇧⌘M" on a Mac, "Ctrl+Shift+M" elsewhere. */
export function shortcutLabel(accel: string, mac = isMac): string {
  const parts = accel.split("+");
  const key = parts.pop() ?? "";
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  const keyName: Record<string, string> = mac
    ? { Backspace: "⌫", Delete: "⌦", Enter: "↩", Return: "↩", Escape: "⎋", Left: "←", Right: "→", Up: "↑", Down: "↓", Tab: "⇥" }
    : { Left: "←", Right: "→", Up: "↑", Down: "↓" };
  const k = keyName[key] ?? key.toUpperCase();
  if (!mac) {
    const out: string[] = [];
    if (mods.has("cmdorctrl") || mods.has("ctrl") || mods.has("control")) out.push("Ctrl");
    if (mods.has("alt") || mods.has("option")) out.push("Alt");
    if (mods.has("shift")) out.push("Shift");
    return [...out, k].join("+");
  }
  // Apple's order: ⌃ ⌥ ⇧ ⌘
  let s = "";
  if (mods.has("ctrl") || mods.has("control")) s += "⌃";
  if (mods.has("alt") || mods.has("option")) s += "⌥";
  if (mods.has("shift")) s += "⇧";
  if (mods.has("cmd") || mods.has("cmdorctrl") || mods.has("command") || mods.has("super")) s += "⌘";
  return s + k;
}

/** Browser fallback: the open HTML menu, drawn by <ContextMenuHost/>. */
export const useHtmlMenu = create<{ menu: { x: number; y: number; entries: MenuEntry[] } | null }>(() => ({ menu: null }));

/** Show a right-click menu at the pointer. */
export async function showContextMenu(e: { clientX: number; clientY: number }, entries: MenuEntry[]): Promise<void> {
  if (!isTauri()) {
    useHtmlMenu.setState({ menu: { x: e.clientX, y: e.clientY, entries } });
    return;
  }
  try {
    const menu = await buildNative(entries);
    await menu.popup();
  } catch (err) {
    console.warn("Native menu failed, using the HTML one", err);
    useHtmlMenu.setState({ menu: { x: e.clientX, y: e.clientY, entries } });
  }
}

let nextId = 0;

async function buildNative(entries: MenuEntry[]) {
  const { Menu } = await import("@tauri-apps/api/menu");
  return Menu.new({ items: await nativeItems(entries) });
}

type NativeItem =
  | import("@tauri-apps/api/menu").MenuItem
  | import("@tauri-apps/api/menu").Submenu
  | import("@tauri-apps/api/menu").PredefinedMenuItem
  | import("@tauri-apps/api/menu").CheckMenuItem;

async function nativeItems(entries: MenuEntry[]): Promise<NativeItem[]> {
  const { MenuItem, Submenu, PredefinedMenuItem, CheckMenuItem } = await import("@tauri-apps/api/menu");
  const items: NativeItem[] = [];
  for (const entry of entries) {
    if ("separator" in entry) {
      items.push(await PredefinedMenuItem.new({ item: "Separator" }));
    } else if ("submenu" in entry) {
      items.push(await Submenu.new({ text: entry.label, enabled: !entry.disabled, items: await nativeItems(entry.submenu) }));
    } else {
      const id = `ctx-${nextId++}`;
      // Shortcuts are only a hint here. On macOS a context menu's key
      // equivalents are inert once it closes; on Linux they would stay bound
      // to the window, so they are left off there.
      const accelerator = isMac ? entry.shortcut : undefined;
      const action = () => entry.onSelect();
      items.push(
        entry.checked !== undefined
          ? await CheckMenuItem.new({ id, text: entry.label, enabled: !entry.disabled, checked: entry.checked, accelerator, action })
          : await MenuItem.new({ id, text: entry.label, enabled: !entry.disabled, accelerator, action }),
      );
    }
  }
  return items;
}
