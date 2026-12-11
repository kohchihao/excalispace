import { nanoid } from "nanoid";

/**
 * Space colours, in the order new spaces get them. The first six are the
 * originals; the rest only appear in the colour picker until you have more spaces.
 */
export const SPACE_COLORS = [
  "#5b8def", // blue
  "#e8743b", // orange
  "#19a979", // green
  "#c45ec7", // purple
  "#d9a520", // gold
  "#13a4b4", // teal
  "#e5484d", // red
  "#e93d82", // pink
  "#6e56cf", // violet
  "#7c7f8a", // grey
];

export const SPACE_COLOR_NAMES: Record<string, string> = {
  "#5b8def": "Blue",
  "#e8743b": "Orange",
  "#19a979": "Green",
  "#c45ec7": "Purple",
  "#d9a520": "Gold",
  "#13a4b4": "Teal",
  "#e5484d": "Red",
  "#e93d82": "Pink",
  "#6e56cf": "Violet",
  "#7c7f8a": "Grey",
};

export const newId = () => nanoid(12);

/** The letter shown on a space chip. */
export const iconFor = (name: string) => (name.trim()[0] ?? "?").toUpperCase();
