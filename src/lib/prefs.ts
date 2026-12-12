import { create } from "zustand";

/** Settings › Appearance switches, kept in localStorage like the theme. */
export interface Prefs {
  /** Tint the window with the space colour. */
  tint: boolean;
  /** Draw the canvas dark when the app is dark (off: canvases stay light). */
  darkCanvas: boolean;
}

const KEY = "excalispace.prefs";
const DEFAULTS: Prefs = { tint: true, darkCanvas: true };

export function parsePrefs(raw: string | null): Prefs {
  try {
    const v = JSON.parse(raw ?? "{}");
    return {
      tint: typeof v.tint === "boolean" ? v.tint : DEFAULTS.tint,
      darkCanvas: typeof v.darkCanvas === "boolean" ? v.darkCanvas : DEFAULTS.darkCanvas,
    };
  } catch {
    return DEFAULTS;
  }
}

const read = (): Prefs => {
  try {
    return parsePrefs(localStorage.getItem(KEY));
  } catch {
    return DEFAULTS;
  }
};

export const usePrefs = create<Prefs & { set(patch: Partial<Prefs>): void }>((set, get) => ({
  ...read(),
  set(patch) {
    set(patch);
    const { tint, darkCanvas } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ tint, darkCanvas }));
    } catch {
      // Only matters at the next launch.
    }
  },
}));
