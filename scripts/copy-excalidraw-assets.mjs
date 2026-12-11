// Copies Excalidraw's fonts into public/ so the app works offline
// (by default the editor loads them from a CDN).
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules/@excalidraw/excalidraw/dist/prod/fonts");
const dest = join(root, "public/fonts");

if (!existsSync(src)) {
  console.warn(`[copy-fonts] ${src} not found; skipping`);
  process.exit(0);
}
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });
console.log("[copy-fonts] Excalidraw fonts copied to public/fonts");
