import { useEffect, useLayoutEffect, useRef } from "react";
import appIcon from "../../src-tauri/icons/128x128@2x.png";

export type AlertButton = {
  label: string;
  onSelect: () => void;
  /** Filled with the space colour; answers Return. */
  isDefault?: boolean;
  /** Answers Esc and a click outside. */
  isCancel?: boolean;
  /** Red text. */
  destructive?: boolean;
};

export type ConfirmDialogProps = {
  title: string;
  body: string;
  /** In the order a Mac alert stacks them: the default first, Cancel last. */
  buttons: AlertButton[];
};

/**
 * A Mac alert: the app icon, a bold title, a short note and the buttons,
 * floating over the window with no dark scrim. Return picks the default
 * button and Esc the Cancel one, wherever focus is; Tab moves between the
 * buttons and Space presses the one with the ring. Focus goes back where it
 * was when the alert closes.
 */
export function ConfirmDialog({ title, body, buttons }: ConfirmDialogProps) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useRef(`alert-${Math.random().toString(36).slice(2)}`).current;
  const latest = useRef(buttons);
  latest.current = buttons;

  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => {
      if (before && document.contains(before)) before.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        latest.current.find((b) => b.isCancel)?.onSelect();
      } else if (e.key === "Enter" && !e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        latest.current.find((b) => b.isDefault)?.onSelect();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Keep keys away from the editor and the sidebar underneath.
    e.stopPropagation();
    if (e.key !== "Tab") return;
    const all = Array.from(box.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    if (all.length === 0) return;
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : i === all.length - 1 ? 0 : i + 1;
    e.preventDefault();
    all[next].focus();
  };

  const stacked = buttons.length > 2;
  // Side by side, a Mac puts Cancel on the left and the default on the right.
  const ordered = stacked ? buttons : [...buttons].reverse();

  return (
    <div className="overlay centered alert-overlay" onMouseDown={() => buttons.find((b) => b.isCancel)?.onSelect()}>
      <div
        ref={box}
        tabIndex={-1}
        className="alert"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <img className="alert-icon" src={appIcon} alt="" width={56} height={56} draggable={false} />
        <h2 id={titleId}>{title}</h2>
        <p>{body}</p>
        <div className={`alert-buttons ${stacked ? "stacked" : ""}`}>
          {ordered.map((b) => (
            <button
              key={b.label}
              className={`btn ${b.isDefault ? "primary" : ""} ${b.destructive ? "danger" : ""}`}
              onClick={b.onSelect}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
