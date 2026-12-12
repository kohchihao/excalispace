import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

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
  /** An optional second paragraph. */
  note?: string;
  /** Any order: the dialog lays them out (see layoutButtons). */
  buttons: AlertButton[];
};

/**
 * Where each button goes. With three or more, a destructive button that isn't
 * the default sits alone on the left, away from the others. The rest go on the
 * right, with Cancel next to the last and the default button last.
 */
export function layoutButtons(buttons: AlertButton[]): { left: AlertButton[]; right: AlertButton[] } {
  const apart = (b: AlertButton) => buttons.length > 2 && !!b.destructive && !b.isDefault;
  const rank = (b: AlertButton) => (b.isDefault ? 2 : b.isCancel ? 1 : 0);
  return {
    left: buttons.filter(apart),
    right: buttons.filter((b) => !apart(b)).sort((a, b) => rank(a) - rank(b)),
  };
}

/**
 * An Arc-style card over a dark scrim: a title, a short note and one row of
 * buttons. Return picks the default
 * button and Esc the Cancel one, wherever focus is; Tab moves between the
 * buttons and Space presses the one with the ring. Focus goes back where it
 * was when the alert closes.
 */
export function ConfirmDialog({ title, body, note, buttons }: ConfirmDialogProps) {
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

  const { left, right } = layoutButtons(buttons);
  const button = (b: AlertButton) => (
    <button
      key={b.label}
      className={`btn ${b.isDefault ? "primary" : ""} ${b.destructive ? "danger" : ""}`}
      onClick={b.onSelect}
    >
      {b.label}
    </button>
  );

  // On <body>, so a panel underneath (Settings) can't clip or shift it.
  return createPortal(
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
        <h2 id={titleId}>{title}</h2>
        <p>{body}</p>
        {note && <p>{note}</p>}
        <div className="alert-buttons">
          {left.map(button)}
          <span className="alert-gap" />
          {right.map(button)}
        </div>
      </div>
    </div>,
    document.body,
  );
}
