import { useEffect, useRef, useState } from "react";
import { inkFor } from "../lib/color";
import { SPACE_COLOR_NAMES, SPACE_COLORS } from "../lib/ids";
import { useApp } from "../lib/store";
import { Icon, SPACE_GLYPHS, type IconName } from "./icons";
import { SpaceGlyph } from "./SpaceGlyph";

/**
 * The New Space popover above the space bar: a name, a colour and an icon.
 * The same popover edits an existing space (right-click a space › Edit Space…).
 * Return creates or saves; Esc or a click outside cancels.
 */
export function SpaceEditor() {
  const editor = useApp((s) => s.spaceEditor);
  const library = useApp((s) => s.library);
  if (!editor || !library) return null;
  const space = editor.mode === "edit" ? library.spaces.find((s) => s.id === editor.spaceId) : undefined;
  if (editor.mode === "edit" && !space) return null;
  return <SpaceEditorBox key={space?.id ?? "new"} spaceId={space?.id} />;
}

function SpaceEditorBox({ spaceId }: { spaceId?: string }) {
  const library = useApp((s) => s.library!);
  const { createSpace, updateSpace, setSpaceEditor } = useApp.getState();
  const existing = library.spaces.find((s) => s.id === spaceId);
  const [name, setName] = useState(existing?.name ?? "");
  const [color, setColor] = useState(existing?.color ?? SPACE_COLORS[library.spaces.length % SPACE_COLORS.length]);
  const [glyph, setGlyph] = useState<IconName | undefined>((existing?.glyph as IconName | undefined) ?? (existing ? undefined : "star"));
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const close = () => setSpaceEditor(null);
  const commit = () => {
    if (!name.trim()) return input.current?.focus();
    if (existing) {
      updateSpace(existing.id, { name, color, glyph });
      close();
    } else createSpace({ name, color, glyph });
  };

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setSpaceEditor(null);
    };
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, [setSpaceEditor]);

  const preview = { id: "preview", name: name || "New space", icon: (name.trim()[0] ?? "N").toUpperCase(), color, glyph, order: "" };

  return (
    <div
      ref={box}
      className="popover space-editor"
      role="dialog"
      aria-modal="true"
      aria-label={existing ? "Edit space" : "New space"}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") close();
        if (e.key === "Enter" && !e.repeat) {
          e.preventDefault();
          commit();
        }
      }}
    >
      <div className="popover-title">
        <SpaceGlyph space={preview} size={22} filled />
        {existing ? "Edit space" : "New space"}
      </div>

      <label className="field">
        <span className="field-label">Name</span>
        <input ref={input} className="text-input" value={name} placeholder="Work, Personal, Trip…" onChange={(e) => setName(e.target.value)} />
      </label>

      <div className="field">
        <span className="field-label">Colour</span>
        <div className="swatches wide" role="radiogroup" aria-label="Colour">
          {SPACE_COLORS.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={c === color}
              aria-label={SPACE_COLOR_NAMES[c] ?? c}
              title={SPACE_COLOR_NAMES[c] ?? c}
              className={`swatch ${c === color ? "selected" : ""}`}
              style={{ ["--swatch" as string]: c, color: inkFor(c) }}
              onClick={() => setColor(c)}
            >
              {c === color && <Icon name="check" size={14} strokeWidth={2} />}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span className="field-label">Icon</span>
        <div className="glyph-grid" role="radiogroup" aria-label="Icon">
          <button
            role="radio"
            aria-checked={!glyph}
            title="First letter of the name"
            className={`glyph-option ${!glyph ? "selected" : ""}`}
            onClick={() => setGlyph(undefined)}
          >
            <span className="glyph-letter">{preview.icon}</span>
          </button>
          {SPACE_GLYPHS.map((g) => (
            <button
              key={g}
              role="radio"
              aria-checked={g === glyph}
              aria-label={g}
              className={`glyph-option ${g === glyph ? "selected" : ""}`}
              onClick={() => setGlyph(g)}
            >
              <Icon name={g} size={16} />
            </button>
          ))}
        </div>
      </div>

      <div className="dialog-actions">
        <button className="btn" onClick={close}>
          Cancel
        </button>
        <button className="btn primary" style={{ background: color, color: inkFor(color) }} onClick={commit}>
          {existing ? "Save" : "Create"}
        </button>
      </div>
    </div>
  );
}
