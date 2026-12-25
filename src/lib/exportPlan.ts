import { ancestorsOf, isHidden, sortByOrder } from "./tree";
import type { Id, Library } from "./types";

/** One canvas to export, and where it goes under the export folder. */
export interface ExportEntry {
  id: Id;
  /** Folder names, then the file name. */
  path: string[];
}

/** A name that is safe as one file or folder name on macOS, Windows and Linux. */
export function safeName(name: string): string {
  const cleaned = name
    .replace(/[\u0000-\u001f/\\:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .replace(/[. ]+$/, "")
    .slice(0, 100);
  return cleaned || "Untitled";
}

/**
 * Lay the whole library out as folders: Space / folder / … / canvas.excalidraw.
 * Archived canvases go under Space / Archive. Clashing names get " (2)", " (3)".
 */
export function exportPlan(library: Library): ExportEntry[] {
  const entries: ExportEntry[] = [];
  const taken = new Set<string>();
  const spaceNames = new Map<Id, string>();
  for (const space of sortByOrder(library.spaces)) {
    let name = safeName(space.name);
    for (let n = 2; [...spaceNames.values()].includes(name); n++) name = `${safeName(space.name)} (${n})`;
    spaceNames.set(space.id, name);
  }

  const canvases = library.nodes
    .filter((n) => n.kind === "canvas" && spaceNames.has(n.spaceId))
    .sort((a, b) => a.createdAt - b.createdAt);
  for (const canvas of canvases) {
    const folders = [
      spaceNames.get(canvas.spaceId)!,
      ...(isHidden(library.nodes, canvas.id) ? ["Archive"] : []),
      ...ancestorsOf(library.nodes, canvas.id).map((a) => safeName(a.name)),
    ];
    const base = safeName(canvas.name);
    let file = `${base}.excalidraw`;
    for (let n = 2; taken.has([...folders, file].join("/").toLowerCase()); n++) file = `${base} (${n}).excalidraw`;
    taken.add([...folders, file].join("/").toLowerCase());
    entries.push({ id: canvas.id, path: [...folders, file] });
  }
  return entries;
}

/** What Export All Canvases did. `missing`: drawings that sync hasn't brought to this Mac yet, from `place`. */
export function exportSummary(result: { exported: number; empty: number }, missing: number, place: string): string {
  const count = (n: number, what: string, plural: string) => `${n} ${n === 1 ? what : plural}`;
  const exported = `Exported ${count(result.exported, "canvas", "canvases")}`;
  const empty = Math.max(0, result.empty - missing);
  const leftOut = empty > 0 ? ` (${count(empty, "empty canvas", "empty canvases")} left out)` : "";
  if (missing === 0) return `${exported}${leftOut}.`;
  const isAre = missing === 1 ? "is" : "are";
  return `${exported}${leftOut}. ${count(missing, "drawing", "drawings")} ${isAre} still on the way from ${place} and not in this export.`;
}
