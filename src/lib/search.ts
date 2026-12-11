import { useEffect, useMemo, useState } from "react";
import { storage, type DrawingHit } from "./storage";
import { useApp } from "./store";
import { isHidden } from "./tree";

/**
 * Canvases whose drawings contain `query`, searched after a short pause in
 * typing. Archived and deleted canvases are left out.
 */
export function useDrawingSearch(query: string, delayMs = 200): DrawingHit[] {
  const [hits, setHits] = useState<DrawingHit[]>([]);
  const library = useApp((s) => s.library);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      storage.searchScenes(q).then(
        (found) => !cancelled && setHits(found),
        () => !cancelled && setHits([]),
      );
    }, delayMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, delayMs]);

  return useMemo(
    () =>
      library
        ? hits.filter((h) => {
            const node = library.nodes.find((n) => n.id === h.id);
            return node?.kind === "canvas" && !isHidden(library.nodes, node.id);
          })
        : [],
    [hits, library],
  );
}
