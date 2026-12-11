import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../lib/store";
import { ancestorsOf, fuzzyScore, isHidden, isInside, sortByOrder } from "../lib/tree";
import type { Id, Library } from "../lib/types";
import { CanvasIcon, FolderIcon } from "../components/icons";
import { Highlight } from "../components/Highlight";
import { useDrawingSearch } from "../lib/search";

interface Entry {
  key: string;
  kind: "canvas" | "folder" | "space";
  label: string;
  /** Where it lives, shown dimmed after the name. */
  where: string;
  color?: string;
  /** For a match inside the drawing: the matching words. */
  snippet?: string;
  run(): void;
}

const MAX_RESULTS = 50;

const pathOf = (library: Library, id: Id, spaceId: Id) =>
  [library.spaces.find((s) => s.id === spaceId)?.name ?? "", ...ancestorsOf(library.nodes, id).map((a) => a.name)].join(
    " / ",
  );

/** Everything you can open: canvases, folders and spaces, from every space. */
function openEntries(library: Library): Entry[] {
  const { openCanvas, revealNode, selectSpace } = useApp.getState();
  const spaces: Entry[] = sortByOrder(library.spaces).map((s) => ({
    key: s.id,
    kind: "space",
    label: s.name,
    where: "Space",
    color: s.color,
    run: () => selectSpace(s.id),
  }));
  const nodes: Entry[] = library.nodes
    .filter((n) => !isHidden(library.nodes, n.id))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((n) => ({
      key: n.id,
      kind: n.kind,
      label: n.name,
      where: pathOf(library, n.id, n.spaceId),
      run: () => (n.kind === "canvas" ? openCanvas(n.id) : revealNode(n.id)),
    }));
  return [...nodes, ...spaces];
}

/** Places a canvas or folder can move to: each space's top level and every folder outside itself. */
function moveEntries(library: Library, nodeId: Id): Entry[] {
  const { moveNode } = useApp.getState();
  const node = library.nodes.find((n) => n.id === nodeId);
  if (!node) return [];
  const roots: Entry[] = sortByOrder(library.spaces).map((s) => ({
    key: s.id,
    kind: "space",
    label: s.name,
    where: s.id === node.spaceId && node.parentId === null ? "Top level (here now)" : "Top level",
    color: s.color,
    run: () => moveNode(nodeId, { spaceId: s.id, parentId: null }),
  }));
  const folders: Entry[] = library.nodes
    .filter((f) => f.kind === "folder" && !isHidden(library.nodes, f.id))
    .filter((f) => f.id !== nodeId && !isInside(library.nodes, f.id, nodeId))
    .map((f) => ({
      key: f.id,
      kind: "folder",
      label: f.name,
      where: pathOf(library, f.id, f.spaceId) + (f.id === node.parentId ? " (here now)" : ""),
      run: () => moveNode(nodeId, { spaceId: f.spaceId, parentId: f.id }),
    }));
  return [...roots, ...folders];
}

/** ⌘O: type to jump anywhere. ⇧⌘M / "Move to…": the same bar, picking a destination. */
export function JumpBar() {
  const jump = useApp((s) => s.jump);
  const library = useApp((s) => s.library);
  const closeJump = useApp((s) => s.closeJump);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery("");
    setIndex(0);
  }, [jump]);

  const drawingHits = useDrawingSearch(jump?.mode === "open" ? query : "");
  const moving = jump?.mode === "move" ? library?.nodes.find((n) => n.id === jump.nodeId) : undefined;

  const results = useMemo(() => {
    if (!jump || !library) return [];
    const all = jump.mode === "open" ? openEntries(library) : moveEntries(library, jump.nodeId);
    if (!query.trim()) return all.slice(0, MAX_RESULTS);
    const byName = all
      .map((e) => ({ e, score: fuzzyScore(e.label, query) ?? (fuzzyScore(`${e.where} ${e.label}`, query) ?? -Infinity) - 20 }))
      .filter((r) => r.score > -Infinity)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_RESULTS)
      .map((r) => r.e);
    // Then canvases whose drawings contain the words, below every name match.
    const listed = new Set(byName.map((e) => e.key));
    const inDrawings: Entry[] = drawingHits
      .filter((h) => !listed.has(h.id))
      .map((h) => {
        const n = library.nodes.find((x) => x.id === h.id)!;
        return {
          key: `text:${h.id}`,
          kind: "canvas",
          label: n.name,
          where: pathOf(library, n.id, n.spaceId),
          snippet: h.snippet,
          run: () => {
            useApp.getState().openCanvas(n.id);
            useApp.getState().revealNode(n.id);
          },
        };
      });
    return [...byName, ...inDrawings].slice(0, MAX_RESULTS);
  }, [jump, library, query, drawingHits]);

  useEffect(() => {
    listRef.current?.querySelector(".jump-item.on")?.scrollIntoView({ block: "nearest" });
  }, [index]);

  if (!jump || !library) return null;

  const choose = (entry: Entry | undefined) => {
    if (!entry) return;
    closeJump();
    entry.run();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") setIndex((i) => Math.min(i + 1, results.length - 1));
    else if (e.key === "ArrowUp") setIndex((i) => Math.max(i - 1, 0));
    else if (e.key === "Enter") choose(results[index]);
    else if (e.key === "Escape") closeJump();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="overlay" onMouseDown={closeJump}>
      <div className="jump" role="dialog" aria-label={moving ? "Move to" : "Jump to"} onMouseDown={(e) => e.stopPropagation()}>
        {moving && <div className="jump-title">Move “{moving.name}” to…</div>}
        <input
          autoFocus
          className="jump-input"
          placeholder={moving ? "Type a folder or space" : "Jump to a canvas, folder or space"}
          value={query}
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={onKey}
        />
        <div className="jump-list" ref={listRef}>
          {results.length === 0 && <div className="empty">No matches</div>}
          {results.map((r, i) => (
            <button
              key={r.key}
              className={`jump-item ${i === index ? "on" : ""}`}
              onMouseMove={() => setIndex(i)}
              onClick={() => choose(r)}
            >
              <span className="row-icon">
                {r.kind === "space" ? (
                  <span className="space-dot" style={{ background: r.color }} />
                ) : r.kind === "folder" ? (
                  <FolderIcon />
                ) : (
                  <CanvasIcon />
                )}
              </span>
              <span className="jump-label">
                {r.label}
                {r.snippet && (
                  <span className="jump-snippet">
                    <Highlight text={r.snippet} query={query.trim().toLowerCase()} />
                  </span>
                )}
              </span>
              <span className="jump-where">{r.where}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
