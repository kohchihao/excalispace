import { Icon, type IconName } from "./icons";

/** A glyph, one sentence and at most one button, centred. */
export function EmptyState({
  glyph,
  text,
  action,
  small,
}: {
  glyph: IconName;
  text: string;
  action?: { label: string; onSelect(): void };
  small?: boolean;
}) {
  return (
    <div className={`empty-state ${small ? "small" : ""}`}>
      <Icon name={glyph} size={small ? 28 : 40} strokeWidth={1} className="empty-glyph" />
      <p>{text}</p>
      {action && (
        <button className="btn" onClick={action.onSelect}>
          {action.label}
        </button>
      )}
    </div>
  );
}
