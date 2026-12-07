"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "./cn";

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  checked?: boolean;
}

/** Small anchored dropdown menu. */
export function Menu({
  trigger,
  items,
  align = "right",
}: {
  trigger: (props: { onClick: () => void; "aria-expanded": boolean }) => ReactNode;
  items: (MenuItem | "divider")[];
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      {trigger({ onClick: () => setOpen((o) => !o), "aria-expanded": open })}
      {open && (
        <div
          role="menu"
          className={cn(
            "animate-fade absolute top-full z-40 mt-1.5 min-w-52 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-pop",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          {items.map((it, i) =>
            it === "divider" ? (
              <div key={i} className="my-1 h-px bg-line" />
            ) : (
              <button
                key={i}
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  it.onSelect();
                }}
                className={cn(
                  "flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-sm hover:bg-surface-2",
                  it.danger ? "text-danger" : "text-ink",
                )}
              >
                {it.icon && <span className="text-ink-3">{it.icon}</span>}
                <span className="flex-1">{it.label}</span>
                {it.checked && <span className="text-accent">✓</span>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
