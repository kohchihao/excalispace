// Stroke icons on a 16px grid, drawn at SF Symbols' regular weight (1.5) so
// they sit next to the system's own controls (currentColor).
import type { CSSProperties } from "react";

const PATHS = {
  sidebar: '<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2.5"/><path d="M6 3v10"/>',
  search: '<circle cx="7" cy="7" r="4.25"/><path d="M10.2 10.2l3.3 3.3"/>',
  grid: '<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1.2"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1.2"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1.2"/><rect x="9" y="9" width="4.5" height="4.5" rx="1.2"/>',
  archive: '<rect x="2" y="3" width="12" height="3" rx="1"/><path d="M3 6v6.5A1.5 1.5 0 0 0 4.5 14h7a1.5 1.5 0 0 0 1.5-1.5V6M6.5 9h3"/>',
  folder: '<path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"/>',
  canvas: '<rect x="2.5" y="2.5" width="11" height="11" rx="2.2"/><path d="M5 10.5c1.2-2.6 2.4-3.6 3.4-2.2.8 1.1 1.7.6 2.6-1.3"/>',
  plus: '<path d="M8 3.5v9M3.5 8h9"/>',
  chevR: '<path d="M6.5 4l3.5 4-3.5 4"/>',
  ellipsis: '<circle cx="3.5" cy="8" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="12.5" cy="8" r=".9" fill="currentColor"/>',
  newdoc: '<path d="M13 8.5v3.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 12V4.5A1.5 1.5 0 0 1 4.5 3H8"/><path d="M11.5 2.3l2.2 2.2L8.2 10H6V7.8z"/>',
  newfolder: '<path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"/><path d="M8 7v4M6 9h4"/>',
  import: '<path d="M8 2.5v7M5.5 7L8 9.5 10.5 7M2.5 9.5v2A1.5 1.5 0 0 0 4 13h8a1.5 1.5 0 0 0 1.5-1.5v-2"/>',
  gear: '<circle cx="8" cy="8" r="2.1"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/><circle cx="8" cy="8" r="4.6"/>',
  paint: '<path d="M8 2.2a5.8 5.8 0 1 0 0 11.6c.9 0 1.2-.6 1.2-1.2 0-.8-.6-1.1-.6-1.8 0-.7.6-1.2 1.3-1.2h1.4a2.5 2.5 0 0 0 2.5-2.5C13.8 4.4 11.2 2.2 8 2.2z"/><circle cx="5" cy="7.5" r=".8"/><circle cx="7.3" cy="5" r=".8"/><circle cx="10.4" cy="5.6" r=".8"/>',
  cloud: '<path d="M4.8 12.5a2.9 2.9 0 0 1-.4-5.8 3.8 3.8 0 0 1 7.3.7 2.6 2.6 0 0 1-.3 5.1z"/>',
  swap: '<path d="M3 5.5h10l-2.5-2.5M13 10.5H3l2.5 2.5"/>',
  lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/>',
  house: '<path d="M2.8 7.2L8 3l5.2 4.2M4.3 6.2v6.3h7.4V6.2M6.8 12.5V9.4h2.4v3.1"/>',
  hammer: '<path d="M9.5 3.2l3.3 3.3-1.6 1.6-3.3-3.3zM8.6 5.9l-5.8 5.8 1.5 1.5 5.8-5.8M8.3 3.3L6.7 2.5"/>',
  briefcase: '<rect x="2.3" y="5" width="11.4" height="8" rx="1.6"/><path d="M5.8 5V3.8a1 1 0 0 1 1-1h2.4a1 1 0 0 1 1 1V5M2.3 8.6h11.4"/>',
  plane: '<path d="M13.5 2.5L2.5 7l4.2 1.4M13.5 2.5L9 13.5 7.6 9.3M13.5 2.5L6.7 8.4"/>',
  sparkle: '<path d="M8 2.2l1.4 3.6 3.6 1.4-3.6 1.4L8 12.2 6.6 8.6 3 7.2l3.6-1.4z"/>',
  keyboard: '<rect x="1.5" y="4" width="13" height="8.5" rx="1.6"/><path d="M4 6.8h.5M6.5 6.8H7M9 6.8h.5M11.5 6.8h.5M5 9.8h6"/>',
  clock: '<circle cx="8" cy="8" r="5.6"/><path d="M8 5v3.2l2.1 1.4"/>',
  eye: '<path d="M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8z"/><circle cx="8" cy="8" r="2"/>',
  pin: '<path d="M9.6 2.4l4 4-1.9.8-2.4 2.4.3 2.4-1 1-5.7-5.7 1-1 2.4.3 2.4-2.4z"/><path d="M5.3 10.7L2.5 13.5"/>',
  book: '<path d="M8 4.2C6.6 3.2 4.6 3 2.5 3.3v9c2.1-.3 4.1-.1 5.5.9 1.4-1 3.4-1.2 5.5-.9v-9c-2.1-.3-4.1-.1-5.5.9zM8 4.2v9"/>',
  heart: '<path d="M8 13.2S2.3 9.8 2.3 6.1A2.9 2.9 0 0 1 8 4.7a2.9 2.9 0 0 1 5.7 1.4C13.7 9.8 8 13.2 8 13.2z"/>',
  bulb: '<path d="M6 11.5h4M6.5 13.5h3M5.2 9.4A4.2 4.2 0 1 1 10.8 9.4c-.5.5-.8 1-.8 1.6V11.5H6V11c0-.6-.3-1.1-.8-1.6z"/>',
  flask: '<path d="M6.2 2.5h3.6M6.7 2.5v3.8L3 12.3a.9.9 0 0 0 .8 1.2h8.4a.9.9 0 0 0 .8-1.2L9.3 6.3V2.5M4.6 9.8h6.8"/>',
  music: '<path d="M6 12.2V3.8l7-1.3v8.4"/><circle cx="4.5" cy="12.2" r="1.5"/><circle cx="11.5" cy="10.9" r="1.5"/>',
  star: '<path d="M8 2.4l1.7 3.5 3.8.5-2.8 2.7.7 3.8L8 11.1l-3.4 1.8.7-3.8-2.8-2.7 3.8-.5z"/>',
  check: '<path d="M3.5 8.5l3 3 6-7"/>',
  share: '<path d="M8 9.5V2.5M5.5 5L8 2.5 10.5 5M5 7H4a1.5 1.5 0 0 0-1.5 1.5v4A1.5 1.5 0 0 0 4 14h8a1.5 1.5 0 0 0 1.5-1.5v-4A1.5 1.5 0 0 0 12 7h-1"/>',
  finder: '<rect x="2.5" y="2.5" width="11" height="11" rx="2.2"/><path d="M8 2.5c-1 2.2-1.2 4.4-.6 6.6M5.5 6v.6M10.5 6v.6M5.2 10.2c1.7 1.1 3.9 1.1 5.6 0"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 16,
  style,
  className,
  strokeWidth = 1.5,
}: {
  name: IconName;
  size?: number;
  style?: CSSProperties;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  );
}

/** Glyphs a space can wear on its chip (New Space › Icon). */
export const SPACE_GLYPHS: readonly IconName[] = [
  "house", "briefcase", "hammer", "plane", "sparkle", "paint",
  "keyboard", "book", "bulb", "flask", "music", "heart",
  "star", "clock", "lock", "eye", "pin", "folder",
];

export const isSpaceGlyph = (name: string | undefined): name is IconName =>
  !!name && (SPACE_GLYPHS as readonly string[]).includes(name);

export const ChevronIcon = ({ open }: { open: boolean }) => (
  <Icon name="chevR" size={12} strokeWidth={1.7} style={{ transform: open ? "rotate(90deg)" : undefined, transition: "transform 120ms" }} />
);
export const FolderIcon = () => <Icon name="folder" />;
export const CanvasIcon = () => <Icon name="canvas" />;
export const PlusIcon = () => <Icon name="plus" />;
export const SearchIcon = () => <Icon name="search" />;
export const DotsIcon = () => <Icon name="ellipsis" />;
export const SidebarIcon = () => <Icon name="sidebar" size={18} />;
export const GridIcon = () => <Icon name="grid" />;
export const ArchiveIcon = () => <Icon name="archive" />;
export const ImportIcon = () => <Icon name="import" />;
