import { useEffect, useMemo, useState } from "react";
import { useApp } from "../lib/store";
import { ancestorsOf, isHidden } from "../lib/tree";
import { relativeTime } from "../lib/time";
import type { Library, LibraryNode } from "../lib/types";
import { CanvasIcon } from "../components/icons";
import { EmptyState } from "../components/EmptyState";
import { showContextMenu } from "../lib/contextMenu";
import { canvasMenu } from "../lib/nodeMenus";

type Sort = "recent" | "name";
type Scope = "space" | "all";

const SORTS: Record<Sort, (a: LibraryNode, b: LibraryNode) => number> = {
  recent: (a, b) => b.updatedAt - a.updatedAt,
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
};

/** Every live canvas as a card with its preview. */
export function GridView() {
  const library = useApp((s) => s.library!);
  const [sort, setSort] = useState<Sort>("recent");
  const [scope, setScope] = useState<Scope>("space");

  const canvases = useMemo(
    () =>
      library.nodes
        .filter((n) => n.kind === "canvas" && !isHidden(library.nodes, n.id))
        .filter((n) => scope === "all" || n.spaceId === library.activeSpaceId)
        .sort(SORTS[sort]),
    [library, sort, scope],
  );

  return (
    <div className="page">
      <div className="page-bar">
        <Segmented<Scope> value={scope} onChange={setScope} options={{ space: "This space", all: "All spaces" }} />
        <span className="page-count">
          {canvases.length} canvas{canvases.length === 1 ? "" : "es"}
        </span>
        <Segmented<Sort> value={sort} onChange={setSort} options={{ recent: "Recent", name: "Name" }} />
      </div>
      {canvases.length === 0 ? (
        <EmptyState
          glyph="grid"
          text={scope === "all" ? "No canvases yet." : "This space has no canvases yet."}
          action={{
            label: "New Canvas",
            onSelect: () => {
              useApp.getState().setView("canvas");
              useApp.getState().createCanvas(null);
            },
          }}
        />
      ) : (
        <div className="cards">
          {canvases.map((n) => (
            <Card key={n.id} node={n} library={library} showSpace={scope === "all"} />
          ))}
        </div>
      )}
    </div>
  );
}

function Card({ node, library, showSpace }: { node: LibraryNode; library: Library; showSpace: boolean }) {
  const thumb = useApp((s) => s.thumbnails[node.id]);
  useEffect(() => useApp.getState().loadThumbnail(node.id), [node.id]);

  const space = library.spaces.find((s) => s.id === node.spaceId);
  const path = [
    ...(showSpace && space ? [space.name] : []),
    ...ancestorsOf(library.nodes, node.id).map((a) => a.name),
  ].join(" › ");

  return (
    <button
      className="card"
      onClick={() => useApp.getState().openCanvas(node.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        void showContextMenu(e, canvasMenu(node));
      }}
      title={node.name}
    >
      <div className="card-thumb">
        {thumb ? <img src={thumb} alt="" draggable={false} /> : <CanvasIcon />}
      </div>
      <div className="card-meta">
        <span className="card-name">{node.name}</span>
        <span className="card-sub">
          {path ? `${path} · ` : ""}
          {relativeTime(node.updatedAt)}
        </span>
      </div>
    </button>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange(v: T): void;
  options: Record<T, string>;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {(Object.keys(options) as T[]).map((k) => (
        <button key={k} role="radio" aria-checked={value === k} className={value === k ? "on" : ""} onClick={() => onChange(k)}>
          {options[k]}
        </button>
      ))}
    </div>
  );
}
