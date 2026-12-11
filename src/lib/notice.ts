import { create } from "zustand";

/** A short message at the bottom of the window, with an optional button. */
export interface Notice {
  text: string;
  tone?: "info" | "error";
  action?: { label: string; run(): void };
}

export const useNotice = create<{ notice: Notice | null }>(() => ({ notice: null }));

let timer: ReturnType<typeof setTimeout> | undefined;

export function showNotice(notice: Notice, ms = 7000) {
  clearTimeout(timer);
  useNotice.setState({ notice });
  timer = setTimeout(() => useNotice.setState({ notice: null }), ms);
}

export function hideNotice() {
  clearTimeout(timer);
  useNotice.setState({ notice: null });
}
