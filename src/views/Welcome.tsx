import { useEffect } from "react";
import appIcon from "../../src-tauri/icons/128x128@2x.png";
import { Icon, type IconName } from "../components/icons";
import { useApp } from "../lib/store";

const POINTS: { icon: IconName; title: string; text: string }[] = [
  { icon: "grid", title: "Spaces keep work apart", text: "Each space has its own canvases, folders and colour. Swipe or press ⌃1–9 to switch." },
  { icon: "search", title: "Jump anywhere with ⌘O", text: "Find any canvas by name, or by words inside the drawing." },
  { icon: "lock", title: "Your drawings stay on this Mac", text: "Every canvas is a plain .excalidraw file in your library folder. No account needed." },
];

/** Shown once, over a brand-new library. */
export function Welcome() {
  const open = useApp((s) => s.welcomeOpen);
  const { setWelcomeOpen, setImportOpen } = useApp.getState();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        setWelcomeOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, setWelcomeOpen]);

  if (!open) return null;
  return (
    <div className="overlay centered sheet-overlay">
      <div className="welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
        <img src={appIcon} alt="" draggable={false} />
        <h1 id="welcome-title">Welcome to Excalispace</h1>
        <div className="welcome-points">
          {POINTS.map((p) => (
            <div key={p.title} className="welcome-point">
              <Icon name={p.icon} size={22} />
              <div>
                <b>{p.title}</b>
                <span>{p.text}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="welcome-actions">
          <button className="btn primary" onClick={() => setWelcomeOpen(false)}>
            Get Started
          </button>
          <button
            className="link-btn"
            onClick={() => {
              setWelcomeOpen(false);
              setImportOpen(true);
            }}
          >
            Import from Excalidraw+…
          </button>
        </div>
      </div>
    </div>
  );
}
