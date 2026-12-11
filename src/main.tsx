import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { App } from "./App";
import { appVariant } from "./lib/devVariant";
import { initWindowChrome } from "./lib/windowChrome";
import "./styles.css";

if (navigator.userAgent.includes("Mac")) document.documentElement.classList.add("is-mac");
// macOS: line the sidebar button up with the traffic lights.
initWindowChrome();

// On macOS the window is translucent behind the sidebar; let it show through.
if (isTauri()) {
  void invoke<string>("window_style")
    .then((style) => style === "vibrant" && document.documentElement.classList.add("vibrant"))
    .catch(() => {});
}

// Excalispace Dev shows a DEV badge so it's never mistaken for the real app.
void appVariant()
  .then((v) => v === "dev" && document.documentElement.classList.add("is-dev"))
  .catch(() => {});

// In development, echo warnings and errors to the terminal running `tauri dev`.
if (import.meta.env.DEV && isTauri()) {
  for (const level of ["warn", "error"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      const message = args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : typeof a === "string" ? a : JSON.stringify(a))).join(" ");
      void invoke("js_log", { level, message }).catch(() => {});
    };
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
