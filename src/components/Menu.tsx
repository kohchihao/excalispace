import { useEffect, useRef } from "react";

export interface MenuItem {
  label: string;
  onSelect(): void;
  danger?: boolean;
}

interface Props {
  x: number;
  y: number;
  items: MenuItem[];
  onClose(): void;
}

/** Small right-click menu. Closes on outside click, Escape or after a choice. */
export function Menu({ x, y, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  // Keep the menu on screen near the bottom and right edges.
  const top = Math.min(y, window.innerHeight - items.length * 30 - 16);
  const left = Math.min(x, window.innerWidth - 200);

  return (
    <div ref={ref} className="menu" style={{ top, left }} role="menu">
      {items.map((item) => (
        <button
          key={item.label}
          role="menuitem"
          className={`menu-item ${item.danger ? "danger" : ""}`}
          onClick={() => {
            onClose();
            item.onSelect();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
