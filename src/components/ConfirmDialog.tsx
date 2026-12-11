import { useEffect, useLayoutEffect, useRef } from "react";

export type ConfirmDialogProps = {
  title: string;
  body: string;
  confirmLabel: string;
  /** Red confirm button (deleting). */
  danger?: boolean;
  /** Optional softer choice shown before Cancel, e.g. "Archive instead". */
  alternative?: { label: string; onSelect: () => void };
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * A centred confirmation over the whole window. Cancel has focus to start, so
 * Return only confirms once you move to the confirm button (Tab). Esc or a
 * click outside cancels; Tab stays inside; focus goes back where it was.
 */
export function ConfirmDialog({ title, body, confirmLabel, danger, alternative, onConfirm, onCancel }: ConfirmDialogProps) {
  const box = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useRef(`confirm-${Math.random().toString(36).slice(2)}`).current;

  // Remember what had focus, and give it back when the dialog goes.
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    cancel.current?.focus();
    return () => {
      if (before && document.contains(before)) before.focus();
    };
  }, []);

  // Esc from anywhere cancels, even if focus slipped out.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Keep keys away from the editor and the sidebar underneath.
    e.stopPropagation();
    if (e.key !== "Tab") return;
    const buttons = Array.from(box.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    if (buttons.length === 0) return;
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.shiftKey ? (i <= 0 ? buttons.length - 1 : i - 1) : i === buttons.length - 1 ? 0 : i + 1;
    e.preventDefault();
    buttons[next].focus();
  };

  return (
    <div className="overlay centered confirm-overlay" onMouseDown={onCancel}>
      <div
        ref={box}
        className="dialog confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId}>{title}</h2>
        <p className="dialog-note">{body}</p>
        <div className="dialog-actions">
          {alternative && (
            <button className="btn big alt" onClick={alternative.onSelect}>
              {alternative.label}
            </button>
          )}
          <button ref={cancel} className="btn big" onClick={onCancel}>
            Cancel
          </button>
          <button className={`btn big ${danger ? "danger" : "primary"}`} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
