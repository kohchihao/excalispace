/**
 * macOS: put the sidebar button on the traffic-light row, right after the
 * green button, and keep it there whether the sidebar is open or closed.
 *
 * The buttons' real position is measured by the app (src-tauri/src/window_chrome.rs),
 * because their size and spacing differ between macOS versions. The numbers
 * below are the only ones to tweak.
 */
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type TrafficLights = { centerY: number; right: number };

/** Space between the green button and the sidebar button's box (px). */
export const TOGGLE_GAP = 10;
/** The sidebar button's box (px); the icon inside is 16px. */
export const TOGGLE_SIZE = 26;
/** Space after the sidebar button before the next thing on the row (px). */
export const AFTER_TOGGLE = 8;
/**
 * Used until the measurement arrives, if it fails, and for the row's centre in
 * full screen. Matches macOS 26 with trafficLightPosition x 16, y 28, where the
 * lights' centre lines up with the breadcrumbs (8px card margin + half of 40px).
 */
export const FALLBACK_LIGHTS: TrafficLights = { centerY: 28, right: 74 };
/** Full screen hides the traffic lights; the button moves to the corner. */
const FULL_SCREEN_LEFT = 12;

export type ChromeVars = {
  "--chrome-center": string;
  "--toggle-left": string;
  "--chrome-reserve": string;
};

/** CSS variables for the measured lights, or for full screen when there are none. */
export function chromeVars(lights: TrafficLights | null): ChromeVars {
  const centerY = lights?.centerY ?? FALLBACK_LIGHTS.centerY;
  const left = lights ? Math.round(lights.right + TOGGLE_GAP) : FULL_SCREEN_LEFT;
  return {
    "--chrome-center": `${Math.round(centerY)}px`,
    "--toggle-left": `${left}px`,
    "--chrome-reserve": `${left + TOGGLE_SIZE + AFTER_TOGGLE}px`,
  };
}

function apply(vars: ChromeVars) {
  const style = document.documentElement.style;
  for (const [k, v] of Object.entries(vars)) style.setProperty(k, v);
}

/** Measure now, shortly after launch, and whenever the window changes size (full screen). */
export function initWindowChrome() {
  if (!document.documentElement.classList.contains("is-mac")) return;
  apply(chromeVars(FALLBACK_LIGHTS));
  if (!isTauri()) return;
  const measure = () =>
    invoke<TrafficLights | null>("traffic_lights")
      .then((l) => apply(chromeVars(l)))
      .catch(() => {});
  void measure();
  // The app moves the buttons into place just after the window opens.
  setTimeout(measure, 300);
  let timer: ReturnType<typeof setTimeout> | undefined;
  void getCurrentWindow().onResized(() => {
    clearTimeout(timer);
    timer = setTimeout(measure, 150);
  });
}
