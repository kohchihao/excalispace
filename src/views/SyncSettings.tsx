import { useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { connectSync, pickSyncFolder, revealSyncFolder, stopSync, syncSummary, useSync, type SyncPlan } from "../lib/sync";
import { folderLabel, planCopy } from "../lib/syncCopy";

/** Settings › Sync: choose a folder in iCloud Drive (or elsewhere) that every Mac shares. */
export function SyncSettings() {
  const sync = useSync();
  const [plan, setPlan] = useState<SyncPlan | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const pick = (icloud: boolean) => void run(async () => setPlan(await pickSyncFolder(icloud)));
  const connect = () => {
    setPlan(null);
    void run(connectSync);
  };
  const stop = () => {
    setConfirmStop(false);
    void run(stopSync);
  };

  return (
    <div className="settings-groups">
      {sync.on ? (
        <section className="group">
          <div className="group-row">
            <div className="group-text">
              <div>Syncing through {sync.place}</div>
              <div className="group-sub" title={sync.path}>
                {folderLabel(sync)}
              </div>
            </div>
            <button className="btn" onClick={revealSyncFolder}>
              {navigator.userAgent.includes("Mac") ? "Show in Finder" : "Show Folder"}
            </button>
          </div>
          <div className="group-row">
            <div className="group-text" role="status">
              <div>Status</div>
              <div className={`group-sub ${sync.trouble ? "error" : ""}`}>{syncSummary(sync)}</div>
            </div>
            <button className="btn" disabled={busy} onClick={() => setConfirmStop(true)}>
              Stop Syncing…
            </button>
          </div>
        </section>
      ) : (
        <section className="group">
          <div className="group-row">
            <div className="group-text">
              <div>iCloud Drive</div>
              <div className="group-sub">
                {!isTauri()
                  ? "Sync works in the desktop app."
                  : sync.icloud
                    ? "Keep your canvases in step on every Mac that uses your Apple Account."
                    : "iCloud Drive is off on this Mac. Turn it on in System Settings to use it here."}
              </div>
            </div>
            <button className="btn primary" disabled={busy || !sync.icloud} onClick={() => pick(true)}>
              Use iCloud Drive…
            </button>
          </div>
          <div className="group-row">
            <div className="group-text">
              <div>Another folder</div>
              <div className="group-sub">Dropbox, Google Drive, or any folder that all your Macs share.</div>
            </div>
            <button className="btn" disabled={busy || !isTauri()} onClick={() => pick(false)}>
              Choose Folder…
            </button>
          </div>
        </section>
      )}
      {error && (
        <div className="group-sub error" role="alert">
          {error}
        </div>
      )}
      <p className="group-sub settings-note">
        Turn sync on here on each Mac. Your library also stays on every Mac, so you can draw offline. If you edit the
        same canvas on two Macs before they catch up, both versions are kept.
      </p>
      {plan && (
        <ConfirmDialog
          {...planCopy(plan)}
          buttons={[
            { label: "Sync", isDefault: true, onSelect: connect },
            { label: "Cancel", isCancel: true, onSelect: () => setPlan(null) },
          ]}
        />
      )}
      {confirmStop && (
        <ConfirmDialog
          title="Stop syncing this Mac?"
          body={`Your canvases stay on this Mac and in ${sync.place}. Changes from now on stay on this Mac, and other Macs keep syncing.`}
          buttons={[
            { label: "Stop Syncing", isDefault: true, onSelect: stop },
            { label: "Cancel", isCancel: true, onSelect: () => setConfirmStop(false) },
          ]}
        />
      )}
    </div>
  );
}
