import { useEffect, useRef, useState } from "react";
import { shortcutLabel, useHtmlMenu, type MenuEntry } from "../lib/contextMenu";

export interface MenuItem {
  label: string;
  onSelect(): void;
  danger?: boolean;
}

interface Props {
  x: number;
  y: number;
  items: MenuEntry[];
  onClose(): void;
}

/**
 * The HTML stand-in for a native menu (plain browser, or if the native one
 * fails). Closes on outside click, Escape or after a choice.
 */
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
  const top = Math.max(8, Math.min(y, window.innerHeight - items.length * 24 - 16));
  const left = Math.min(x, window.innerWidth - 230);

  return (
    <div ref={ref} className="menu" style={{ top, left }} role="menu">
      <Entries items={items} onClose={onClose} />
    </div>
  );
}

function Entries({ items, onClose }: { items: MenuEntry[]; onClose(): void }) {
  const [openSub, setOpenSub] = useState<number | null>(null);
  return (
    <>
      {items.map((item, i) => {
        if ("separator" in item) return <div key={i} className="menu-sep" role="separator" />;
        if ("submenu" in item)
          return (
            <div key={i} className="menu-sub" onMouseEnter={() => setOpenSub(i)} onMouseLeave={() => setOpenSub(null)}>
              <button role="menuitem" aria-haspopup="menu" className="menu-item" disabled={item.disabled}>
                <span className="menu-label">{item.label}</span>
                <span className="menu-arrow">›</span>
              </button>
              {openSub === i && !item.disabled && (
                <div className="menu nested" role="menu">
                  <Entries items={item.submenu} onClose={onClose} />
                </div>
              )}
            </div>
          );
        return (
          <button
            key={i}
            role={item.checked !== undefined ? "menuitemcheckbox" : "menuitem"}
            aria-checked={item.checked}
            className={`menu-item ${item.danger ? "danger" : ""}`}
            disabled={item.disabled}
            onMouseEnter={() => setOpenSub(null)}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            <span className="menu-check">{item.checked ? "✓" : ""}</span>
            <span className="menu-label">{item.label}</span>
            {item.shortcut && <span className="menu-key">{shortcutLabel(item.shortcut)}</span>}
          </button>
        );
      })}
    </>
  );
}

/** Draws the HTML menu that showContextMenu opens outside the app. */
export function ContextMenuHost() {
  const menu = useHtmlMenu((s) => s.menu);
  if (!menu) return null;
  return <Menu x={menu.x} y={menu.y} items={menu.entries} onClose={() => useHtmlMenu.setState({ menu: null })} />;
}
