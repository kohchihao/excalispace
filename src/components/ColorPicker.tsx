import { useEffect, useRef } from "react";
import { SPACE_COLOR_NAMES, SPACE_COLORS } from "../lib/ids";

interface Props {
  x: number;
  y: number;
  current: string;
  onPick(color: string): void;
  onClose(): void;
}

const WIDTH = 5 * 28 + 4 * 6 + 2 * 10; // five swatches a row, gaps, padding

/** A small palette of space colours. The current colour is ticked; a pick closes it. */
export function ColorPicker({ x, y, current, onPick, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  // It opens from the space bar at the bottom of the sidebar, so keep it on screen.
  const top = Math.max(8, Math.min(y, window.innerHeight - 120));
  const left = Math.max(8, Math.min(x, window.innerWidth - WIDTH - 8));

  return (
    <div ref={ref} className="menu color-picker" style={{ top, left }} role="dialog" aria-label="Space colour">
      <div className="color-picker-title">Space colour</div>
      <div className="swatches" role="radiogroup">
        {SPACE_COLORS.map((color) => {
          const selected = color.toLowerCase() === current.toLowerCase();
          return (
            <button
              key={color}
              role="radio"
              aria-checked={selected}
              aria-label={SPACE_COLOR_NAMES[color] ?? color}
              title={SPACE_COLOR_NAMES[color] ?? color}
              className={`swatch ${selected ? "selected" : ""}`}
              style={{ ["--swatch" as string]: color }}
              onClick={() => {
                onPick(color);
                onClose();
              }}
            >
              {selected && (
                <svg width={14} height={14} viewBox="0 0 16 16" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3.5 8.5l3 3 6-7" />
                </svg>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
