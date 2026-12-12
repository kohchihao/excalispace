/** Relative luminance of a #rrggbb colour (WCAG). */
export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const channel = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

const INK_DARK = "#1d1d22";
const INK_LIGHT = "#ffffff";

/**
 * Text colour for a label on this colour. White, as on Mac accent colours,
 * unless the colour is light enough (gold, yellow, pale tints) that white
 * would wash out.
 */
export function inkFor(hex: string): string {
  return luminance(hex) > 0.4 ? INK_DARK : INK_LIGHT;
}
