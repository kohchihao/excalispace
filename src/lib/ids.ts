import { nanoid } from "nanoid";

export const SPACE_COLORS = ["#5b8def", "#e8743b", "#19a979", "#c45ec7", "#d9a520", "#13a4b4"];

export const newId = () => nanoid(12);

/** The letter shown on a space chip. */
export const iconFor = (name: string) => (name.trim()[0] ?? "?").toUpperCase();
