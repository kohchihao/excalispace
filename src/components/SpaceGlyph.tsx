import { inkFor } from "../lib/color";
import type { Space } from "../lib/types";
import { Icon, isSpaceGlyph } from "./icons";

/**
 * A space's symbol: its chosen glyph, or the first letter of its name.
 * `bare` draws just the symbol (in currentColor, for the chips); otherwise it
 * sits on a rounded square, filled with the space colour or tinted.
 */
export function SpaceGlyph({ space, size = 16, filled, bare }: { space: Space; size?: number; filled?: boolean; bare?: boolean }) {
  const inner = isSpaceGlyph(space.glyph) ? (
    <Icon name={space.glyph} size={bare ? size : Math.round(size * 0.72)} strokeWidth={1.6} />
  ) : (
    <span className="glyph-letter" style={{ fontSize: Math.round((bare ? size : size) * 0.68) }}>
      {space.icon}
    </span>
  );
  if (bare) return inner;
  return (
    <span
      className="space-glyph"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size / 3.2),
        background: filled ? space.color : `color-mix(in srgb, ${space.color} 18%, transparent)`,
        color: filled ? inkFor(space.color) : space.color,
      }}
    >
      {inner}
    </span>
  );
}
