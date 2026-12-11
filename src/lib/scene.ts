import { generateKeyBetween } from "fractional-indexing";

/** The parts of a .excalidraw file the app reads. */
export interface SceneData {
  type?: string;
  elements?: { index?: unknown }[];
  appState?: Record<string, unknown>;
  files?: Record<string, unknown>;
  [key: string]: unknown;
}

const isValidIndex = (index: unknown) => {
  if (typeof index !== "string") return false;
  try {
    generateKeyBetween(index, null);
    return true;
  } catch {
    return false;
  }
};

/**
 * Make a scene from elsewhere safe to open. Excalidraw stops loading a scene
 * whose element order keys are malformed, so if any key is bad all keys are
 * dropped and the editor numbers the elements again in file order.
 */
export function repairScene<T extends SceneData>(data: T): T {
  const elements = Array.isArray(data.elements) ? data.elements : [];
  const broken = elements.some((e) => e.index !== undefined && e.index !== null && !isValidIndex(e.index));
  return {
    ...data,
    elements: broken ? elements.map(({ index: _drop, ...rest }) => rest) : elements,
    appState: data.appState ?? {},
    files: data.files ?? {},
  };
}

/** The words a scene shows: live text elements and frame names, whitespace collapsed. Mirrors src-tauri/src/search.rs. */
export function sceneWords(json: string): string[] {
  let scene: { elements?: Record<string, unknown>[] };
  try {
    scene = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(scene.elements)) return [];
  return scene.elements
    .filter((el) => !el.isDeleted)
    .map((el) =>
      el.type === "text"
        ? (el.originalText ?? el.text)
        : el.type === "frame" || el.type === "magicframe"
          ? el.name
          : undefined,
    )
    .filter((t): t is string => typeof t === "string")
    .map((t) => t.split(/\s+/).filter(Boolean).join(" "))
    .filter(Boolean);
}
