import { useEffect, useMemo, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  importedRefs,
  runImport,
  sourceFromFiles,
  sourceFromFolder,
  sourceFromPlus,
  type ImportProgress,
  type ImportSource,
} from "../lib/importer";
import { useApp } from "../lib/store";
import { sortByOrder } from "../lib/tree";
import type { Id } from "../lib/types";

type Step =
  | { kind: "source" }
  | { kind: "loading"; label: string }
  | { kind: "preview"; source: ImportSource }
  | { kind: "running"; progress: ImportProgress }
  | { kind: "done"; progress: ImportProgress; spaceId: Id | null; stopped: boolean };

const TOP_LEVEL = "";
const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** Import from a folder of .excalidraw files, picked files, or Excalidraw+. */
export function ImportDialog() {
  const isOpen = useApp((s) => s.importOpen);
  const setImportOpen = useApp((s) => s.setImportOpen);
  const [step, setStep] = useState<Step>({ kind: "source" });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setStep({ kind: "source" });
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;
  const busy = step.kind === "running" || step.kind === "loading";
  const close = () => !busy && setImportOpen(false);

  const load = async (label: string, get: () => Promise<ImportSource | null>) => {
    setError(null);
    setStep({ kind: "loading", label });
    try {
      const source = await get();
      setStep(source ? { kind: "preview", source } : { kind: "source" });
    } catch (e) {
      setError(String(e));
      setStep({ kind: "source" });
    }
  };

  return (
    <div className="overlay centered sheet-overlay" onMouseDown={close}>
      <div className="dialog sheet" role="dialog" aria-modal="true" aria-label="Import" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>Import drawings</h2>
          {!busy && step.kind !== "source" && (
            <button className="icon-btn" aria-label="Close" onClick={close}>
              ✕
            </button>
          )}
        </div>
        {error && <p className="dialog-error">{error}</p>}
        {step.kind === "source" && (
          <>
            <SourceStep onLoad={load} />
            <div className="dialog-actions">
              <button className="btn" onClick={close}>
                Cancel
              </button>
            </div>
          </>
        )}
        {step.kind === "loading" && <p className="dialog-note">{step.label}</p>}
        {step.kind === "preview" && (
          <PreviewStep
            source={step.source}
            onBack={() => setStep({ kind: "source" })}
            onStart={async (items, options) => {
              let stop = false;
              stopRef.current = () => (stop = true);
              const { progress, firstSpaceId } = await runImport(
                step.source,
                items,
                options,
                (p) => setStep({ kind: "running", progress: p }),
                () => stop,
              );
              setStep({ kind: "done", progress, spaceId: firstSpaceId, stopped: stop });
            }}
          />
        )}
        {step.kind === "running" && <RunningStep progress={step.progress} />}
        {step.kind === "done" && (
          <DoneStep
            {...step}
            onClose={() => {
              const lib = useApp.getState().library;
              if (step.spaceId && lib?.spaces.some((s) => s.id === step.spaceId)) useApp.getState().selectSpace(step.spaceId);
              setImportOpen(false);
            }}
          />
        )}
      </div>
    </div>
  );
}

/** Lets the running step's Stop button reach the loop started in PreviewStep. */
const stopRef: { current: () => void } = { current: () => {} };

function SourceStep({ onLoad }: { onLoad(label: string, get: () => Promise<ImportSource | null>): void }) {
  if (!isTauri()) return <p className="dialog-note">Importing works in the desktop app, not in the browser preview.</p>;

  const pickFolder = () =>
    onLoad("Looking for .excalidraw files…", async () => {
      const path = await open({ directory: true, title: "Choose a folder of .excalidraw files" });
      return typeof path === "string" ? sourceFromFolder(path) : null;
    });
  const pickFiles = () =>
    onLoad("Reading files…", async () => {
      const paths = await open({ multiple: true, filters: [{ name: "Excalidraw", extensions: ["excalidraw"] }] });
      return paths && paths.length ? sourceFromFiles(Array.isArray(paths) ? paths : [paths]) : null;
    });

  return (
    <div className="import-sources">
      <section>
        <h3>From files</h3>
        <p className="dialog-note">Subfolders become folders. Your files are copied, not moved.</p>
        <div className="dialog-actions start">
          <button className="btn primary" onClick={pickFolder}>
            Choose a folder…
          </button>
          <button className="btn" onClick={pickFiles}>
            Choose files…
          </button>
        </div>
      </section>
      <PlusSection onLoad={onLoad} />
    </div>
  );
}

function PlusSection({ onLoad }: { onLoad(label: string, get: () => Promise<ImportSource | null>): void }) {
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    invoke<boolean>("plus_has_key").then(setHasKey, (e) => {
      // No usable keychain: still show the field, with the reason above it.
      setHasKey(false);
      setError(String(e));
    });
  }, []);

  const saveKey = async () => {
    setError(null);
    try {
      await invoke("plus_set_key", { key });
      setKey("");
      setHasKey(true);
    } catch (e) {
      setError(String(e));
    }
  };
  const removeKey = async () => {
    await invoke("plus_clear_key").catch((e) => setError(String(e)));
    setHasKey(false);
  };

  return (
    <section>
      <h3>From Excalidraw+</h3>
      <p className="dialog-note">
        Uses your own API key (Excalidraw+ workspace settings, API keys). Each collection becomes a folder. The key is kept
        in your system keychain and only sent to api.excalidraw.com.
      </p>
      {error && <p className="dialog-error">{error}</p>}
      {hasKey === false && (
        <form
          className="key-row"
          onSubmit={(e) => {
            e.preventDefault();
            void saveKey();
          }}
        >
          <input
            type="password"
            placeholder="Paste your API key"
            value={key}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setKey(e.target.value)}
          />
          <button className="btn" disabled={!key.trim()} type="submit">
            Save key
          </button>
        </form>
      )}
      {hasKey && (
        <div className="dialog-actions start">
          <button className="btn primary" onClick={() => onLoad("Listing your Excalidraw+ scenes…", sourceFromPlus)}>
            Load my scenes
          </button>
          <button className="btn" onClick={removeKey}>
            Remove key
          </button>
        </div>
      )}
    </section>
  );
}

function PreviewStep({
  source,
  onBack,
  onStart,
}: {
  source: ImportSource;
  onBack(): void;
  onStart(items: ImportSource["items"], options: Parameters<typeof runImport>[2]): void;
}) {
  const library = useApp((s) => s.library!);
  const spaces = sortByOrder(library.spaces);
  const seen = useMemo(() => importedRefs(library, source.kind), [library, source.kind]);
  const fresh = source.items.filter((i) => !seen.has(i.ref));
  const skipped = source.items.length - fresh.length;

  // Top-level groups (the first folder, or the collection) can be left out.
  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of fresh) counts.set(i.folders[0] ?? TOP_LEVEL, (counts.get(i.folders[0] ?? TOP_LEVEL) ?? 0) + 1);
    return [...counts].sort(([a], [b]) => (a === TOP_LEVEL ? -1 : b === TOP_LEVEL ? 1 : a.localeCompare(b)));
  }, [fresh]);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<"new" | Id>("new");
  const [spaceName, setSpaceName] = useState(source.title);
  const [collectionsAsSpaces, setCollectionsAsSpaces] = useState(false);
  const isPlus = source.kind === "excalidraw-plus";

  const chosen = fresh.filter((i) => !excluded.has(i.folders[0] ?? TOP_LEVEL));
  const folderCount = new Set(chosen.flatMap((i) => i.folders.map((_, k) => i.folders.slice(0, k + 1).join("/")))).size;

  if (fresh.length === 0)
    return (
      <>
        <p className="dialog-note">
          {source.items.length === 0
            ? source.kind === "excalidraw-plus"
              ? "No scenes found in your Excalidraw+ workspace."
              : "No .excalidraw files found there."
            : `All ${plural(source.items.length, "canvas", "canvases")} from “${source.title}” are already here, so there's nothing new to bring in.`}
        </p>
        <div className="dialog-actions">
          <button className="btn" onClick={onBack}>
            Back
          </button>
        </div>
      </>
    );

  return (
    <>
      <p className="dialog-summary">
        {plural(chosen.length, "canvas", "canvases")} in {plural(folderCount, "folder")} from “{source.title}”.
        {skipped > 0 && ` ${plural(skipped, "was", "were")} imported before and will be skipped.`}
        {source.truncated && " The folder has more files than one import takes; import a subfolder for the rest."}
      </p>

      {groups.length > 1 && (
        <div className="group-list">
          {groups.map(([name, count]) => (
            <label key={name} className="group-row">
              <input
                type="checkbox"
                checked={!excluded.has(name)}
                onChange={(e) => {
                  const next = new Set(excluded);
                  if (e.target.checked) next.delete(name);
                  else next.add(name);
                  setExcluded(next);
                }}
              />
              <span className="group-name">{name || "Top level"}</span>
              <span className="group-count">{count}</span>
            </label>
          ))}
        </div>
      )}

      <div className="target">
        {isPlus && (
          <label className="radio-row">
            <input type="checkbox" checked={collectionsAsSpaces} onChange={(e) => setCollectionsAsSpaces(e.target.checked)} />
            Make each collection its own space
          </label>
        )}
        {!(isPlus && collectionsAsSpaces) && (
          <>
            <label className="radio-row">
              <input type="radio" checked={target === "new"} onChange={() => setTarget("new")} />
              New space named
              <input className="text-input" value={spaceName} onChange={(e) => setSpaceName(e.target.value)} disabled={target !== "new"} />
            </label>
            <label className="radio-row">
              <input type="radio" checked={target !== "new"} onChange={() => setTarget(library.activeSpaceId)} />
              Add to
              <select
                className="text-input"
                value={target === "new" ? library.activeSpaceId : target}
                onChange={(e) => setTarget(e.target.value)}
                disabled={target === "new"}
              >
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>

      <div className="dialog-actions">
        <button className="btn" onClick={onBack}>
          Back
        </button>
        <button
          className="btn primary"
          disabled={chosen.length === 0}
          onClick={() =>
            onStart(chosen, {
              target: target === "new" ? { kind: "new", name: spaceName } : { kind: "existing", spaceId: target },
              collectionsAsSpaces: isPlus && collectionsAsSpaces,
            })
          }
        >
          Import {plural(chosen.length, "canvas", "canvases")}
        </button>
      </div>
    </>
  );
}

function RunningStep({ progress }: { progress: ImportProgress }) {
  const [stopping, setStopping] = useState(false);
  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <>
      <p className="dialog-summary">
        Importing {progress.done} of {progress.total}…
      </p>
      <div className="progress">
        <div style={{ width: `${pct}%` }} />
      </div>
      <div className="dialog-actions">
        <button
          className="btn"
          disabled={stopping}
          onClick={() => {
            setStopping(true);
            stopRef.current();
          }}
        >
          {stopping ? "Stopping…" : "Stop"}
        </button>
      </div>
    </>
  );
}

function DoneStep({ progress, stopped, onClose }: { progress: ImportProgress; stopped: boolean; onClose(): void }) {
  const imported = progress.done - progress.failed.length;
  return (
    <>
      <p className="dialog-summary">
        Imported {plural(imported, "canvas", "canvases")}
        {stopped ? `, then stopped with ${progress.total - progress.done} left` : ""}.
        {progress.missingImages > 0 && ` ${plural(progress.missingImages, "canvas", "canvases")} came in without some images.`}
      </p>
      {progress.failed.length > 0 && (
        <div className="failures">
          <p>{plural(progress.failed.length, "drawing")} couldn't be imported:</p>
          <ul>
            {progress.failed.slice(0, 6).map((f) => (
              <li key={f.name}>
                {f.name}: {f.error}
              </li>
            ))}
            {progress.failed.length > 6 && <li>and {progress.failed.length - 6} more</li>}
          </ul>
        </div>
      )}
      <div className="dialog-actions">
        <button className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>
    </>
  );
}
