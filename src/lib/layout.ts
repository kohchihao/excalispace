/**
 * Window layout: which bars show. The sidebar and the header stay mounted and
 * animate open or closed (styles.css, "Layout animation"), so these flags only
 * pick the end state.
 */
export type Layout = {
  /** The left sidebar is open. */
  sidebarOpen: boolean;
  /** The breadcrumb header above the canvas is shown. */
  headerShown: boolean;
};

export function layoutFor(sidebarHidden: boolean, focusMode: boolean): Layout {
  return { sidebarOpen: !sidebarHidden && !focusMode, headerShown: !focusMode };
}

/** Fired on window once a layout animation ends, so the editor can re-measure. */
export const LAYOUT_SETTLED = "excalispace:layout-settled";

/** Properties whose transitions change the editor's size or position. */
const LAYOUT_PROPS = new Set(["width", "height", "margin-left", "margin-top", "margin-right", "margin-bottom"]);

/** Whether a transitionend should be treated as the layout settling. */
export function isLayoutTransition(propertyName: string, className: string): boolean {
  if (!LAYOUT_PROPS.has(propertyName)) return false;
  return /\b(sidebar-shell|main|header-shell)\b/.test(className);
}
