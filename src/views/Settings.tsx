import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Icon, type IconName } from "../components/icons";
import { revealDataFolder } from "../lib/exporter";
import { usePrefs } from "../lib/prefs";
import { useApp, type SettingsPane } from "../lib/store";
import { SyncSettings } from "./SyncSettings";
import { useThemeChoice, type ThemeChoice } from "../lib/theme";

const PANES: { id: SettingsPane; label: string; icon: IconName }[] = [
  { id: "general", label: "General", icon: "gear" },
  { id: "sync", label: "Sync", icon: "cloud" },
  { id: "appearance", label: "Appearance", icon: "paint" },
];

/** Settings (⌘,): a small window with a sidebar of panes, as in System Settings. */
export function Settings() {
  const pane = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);

  useEffect(() => {
    if (!pane) return;
    const onKey = (e: KeyboardEvent) => {
      // An alert on top (Remove Key) takes Esc for itself.
      if (e.key === "Escape" && !document.querySelector(".alert")) {
        e.stopPropagation();
        setSettings(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pane, setSettings]);

  if (!pane) return null;
  return (
    <div className="overlay centered sheet-overlay" onMouseDown={() => setSettings(null)}>
      <div className="settings" role="dialog" aria-modal="true" aria-label="Settings" onMouseDown={(e) => e.stopPropagation()}>
        <nav className="settings-nav">
          <div className="settings-head">Settings</div>
          {PANES.map((p) => (
            <button key={p.id} className={`row ${pane === p.id ? "active" : ""}`} onClick={() => setSettings(p.id)}>
              <span className="row-icon">
                <Icon name={p.icon} />
              </span>
              <span className="row-name">{p.label}</span>
            </button>
          ))}
        </nav>
        <div className="settings-body">
          <h2>{PANES.find((p) => p.id === pane)!.label}</h2>
          {pane === "general" ? <General /> : pane === "sync" ? <SyncSettings /> : <Appearance />}
          <div className="dialog-actions">
            <button className="btn primary" onClick={() => setSettings(null)}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function General() {
  const [dir, setDir] = useState<string | null>(null);
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    invoke<string>("data_dir").then(setDir, () => setDir(null));
    invoke<boolean>("plus_has_key").then(setHasKey, (e) => {
      setHasKey(false);
      setKeyError(String(e));
    });
  }, []);

  const removeKey = async () => {
    setConfirmRemove(false);
    try {
      await invoke("plus_clear_key");
      setHasKey(false);
    } catch (e) {
      setKeyError(String(e));
    }
  };

  return (
    <div className="settings-groups">
      <section className="group">
        <div className="group-row">
          <div className="group-text">
            <div>Library location</div>
            <div className="group-sub" title={dir ?? undefined}>
              {dir ?? (isTauri() ? "…" : "In this browser (development)")}
            </div>
          </div>
          <button className="btn" disabled={!isTauri()} onClick={revealDataFolder}>
            {navigator.userAgent.includes("Mac") ? "Show in Finder" : "Show Folder"}
          </button>
        </div>
        <div className="group-row">
          <div className="group-text">
            <div>Backups</div>
            <div className="group-sub">A copy of your library list is kept each day, for the last 10 days.</div>
          </div>
        </div>
      </section>

      <section className="group">
        <div className="group-row">
          <div className="group-text">
            <div>Excalidraw+ API key</div>
            <div className="group-sub">
              {keyError
                ? keyError
                : hasKey
                  ? "In your Keychain. Used only to import from Excalidraw+."
                  : "None saved. Add one in File › Import… to bring in your Excalidraw+ scenes."}
            </div>
          </div>
          {hasKey && (
            <button className="btn danger" onClick={() => setConfirmRemove(true)}>
              Remove Key…
            </button>
          )}
        </div>
      </section>
      {confirmRemove && (
        <ConfirmDialog
          title="Remove your Excalidraw+ key?"
          body="You'll paste it again the next time you import from Excalidraw+. Canvases you already imported stay."
          buttons={[
            { label: "Remove Key", destructive: true, onSelect: () => void removeKey() },
            { label: "Cancel", isCancel: true, isDefault: true, onSelect: () => setConfirmRemove(false) },
          ]}
        />
      )}
    </div>
  );
}

const THEMES: { id: ThemeChoice; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "Auto" },
];

function Appearance() {
  const choice = useThemeChoice((s) => s.choice);
  const setChoice = useThemeChoice((s) => s.setChoice);
  const prefs = usePrefs();

  return (
    <div className="settings-groups">
      <section className="group">
        <div className="group-row column">
          <div>Appearance</div>
          <div className="theme-cards" role="radiogroup" aria-label="Appearance">
            {THEMES.map((t) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={choice === t.id}
                className={`theme-card ${choice === t.id ? "selected" : ""}`}
                onClick={() => setChoice(t.id)}
              >
                <span className={`theme-preview ${t.id}`}>
                  <span className="tp-sidebar" />
                  <span className="tp-card" />
                </span>
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>
      <section className="group">
        <label className="group-row">
          <div className="group-text">
            <div>Tint the window with the space colour</div>
            <div className="group-sub">Each space gives the sidebar a wash of its colour.</div>
          </div>
          <Toggle on={prefs.tint} onChange={(tint) => prefs.set({ tint })} />
        </label>
        <label className="group-row">
          <div className="group-text">
            <div>Dark canvas in Dark mode</div>
            <div className="group-sub">Off keeps drawings on a white canvas whatever the theme.</div>
          </div>
          <Toggle on={prefs.darkCanvas} onChange={(darkCanvas) => prefs.set({ darkCanvas })} />
        </label>
      </section>
    </div>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange(on: boolean): void }) {
  return (
    <button role="switch" aria-checked={on} className={`toggle ${on ? "on" : ""}`} onClick={() => onChange(!on)}>
      <span className="toggle-knob" />
    </button>
  );
}
