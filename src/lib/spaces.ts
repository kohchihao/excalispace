import type { Id, Library } from "./types";

/** A #rgb or #rrggbb colour, the only form a space colour is stored in. */
export const isHexColor = (color: string) => /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color);

/** The library with one space's colour changed. Unknown ids or bad colours leave it as it was. */
export function setSpaceColor(lib: Library, id: Id, color: string): Library {
  if (!isHexColor(color)) return lib;
  const space = lib.spaces.find((s) => s.id === id);
  if (!space || space.color.toLowerCase() === color.toLowerCase()) return lib;
  return { ...lib, spaces: lib.spaces.map((s) => (s.id === id ? { ...s, color: color.toLowerCase() } : s)) };
}
