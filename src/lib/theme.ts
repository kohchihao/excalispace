import { useSyncExternalStore } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { create } from "zustand";

/** What the user picked in View › Theme. "system" follows the Mac's appearance. */
export type ThemeChoice = "light" | "dark" | "system";
export type Theme = "light" | "dark";

export const THEME_CHOICES: readonly ThemeChoice[] = ["light", "dark", "system"];
const STORAGE_KEY = "excalispace.theme";

/** A stored value back to a choice; anything unknown means "system". */
export function parseThemeChoice(raw: unknown): ThemeChoice {
  return THEME_CHOICES.includes(raw as ThemeChoice) ? (raw as ThemeChoice) : "system";
}

/** The theme to draw with, given the choice and whether the system is dark. */
export function resolveTheme(choice: ThemeChoice, systemDark: boolean): Theme {
  if (choice === "system") return systemDark ? "dark" : "light";
  return choice;
}

/** The choice behind a "theme-…" menu command id, or null for other ids. */
export function themeChoiceForCommand(id: string): ThemeChoice | null {
  const m = /^theme-(light|dark|system)$/.exec(id);
  return m ? (m[1] as ThemeChoice) : null;
}

function readStored(): ThemeChoice {
  try {
    return parseThemeChoice(localStorage.getItem(STORAGE_KEY));
  } catch {
    return "system";
  }
}

/**
 * Tells the native side about the choice: it ticks the matching View › Theme
 * item and sets the window's appearance (title bar, translucent sidebar), or
 * hands it back to the system for "system".
 */
function syncNative(choice: ThemeChoice) {
  if (!isTauri()) return;
  void invoke("apply_theme", { choice }).catch((e) => console.warn("Couldn't apply theme natively", e));
}

interface ThemeState {
  choice: ThemeChoice;
  setChoice(choice: ThemeChoice): void;
}

export const useThemeChoice = create<ThemeState>((set) => ({
  choice: readStored(),
  setChoice(choice) {
    try {
      localStorage.setItem(STORAGE_KEY, choice);
    } catch {
      // Not being able to remember it only matters at the next launch.
    }
    set({ choice });
    syncNative(choice);
  },
}));

/** Call once at startup so the menu ticks and window appearance match the saved choice. */
export const initNativeTheme = () => syncNative(useThemeChoice.getState().choice);

// Guarded so the pure helpers above can be unit-tested outside a browser.
const darkQuery = typeof window === "undefined" ? null : window.matchMedia("(prefers-color-scheme: dark)");
const useSystemDark = () =>
  useSyncExternalStore(
    (cb) => {
      darkQuery?.addEventListener("change", cb);
      return () => darkQuery?.removeEventListener("change", cb);
    },
    () => darkQuery?.matches ?? false,
  );

/** The theme the app and canvas draw with right now. */
export function useTheme(): Theme {
  const choice = useThemeChoice((s) => s.choice);
  const systemDark = useSystemDark();
  return resolveTheme(choice, systemDark);
}
