"use client";
import { useState } from "react";
import { Hand, Lasso, MousePointer2, Redo2, Trash, Undo2, X } from "lucide-react";
import type { InkTool } from "@/lib/types";
import { cn } from "@/components/ui/cn";
import { COLORS, WIDTHS, type InkStore, type InkTools, type PenSlot } from "./useInk";

/**
 * The floating pen tray shown in notebook mode:
 * undo/redo · select · lasso · eraser · pencil · pens · highlighter · close.
 * Tap the active pen again to change its colour and thickness.
 */
export function InkToolbar({
  tools,
  store,
  hasSelection,
  onDeleteSelection,
  onClose,
  className,
}: {
  tools: InkTools;
  store: InkStore;
  hasSelection: boolean;
  onDeleteSelection: () => void;
  onClose: () => void;
  className?: string;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const editSlot = tools.slots.find((s) => s.id === editing) ?? null;
  const touchDevice = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

  return (
    <div className={cn("pointer-events-none flex flex-col items-center gap-2", className)}>
      <div
        role="toolbar"
        aria-label="Pens"
        className="no-scrollbar pointer-events-auto flex max-w-[calc(100vw-16px)] items-center gap-0.5 overflow-x-auto rounded-xl border border-line bg-surface px-1.5 py-1 shadow-pop"
      >
        <Btn label="Undo (Ctrl+Z)" disabled={!store.canUndo} onClick={store.undo}>
          <Undo2 size={17} />
        </Btn>
        <Btn label="Redo (Ctrl+Y)" disabled={!store.canRedo} onClick={store.redo}>
          <Redo2 size={17} />
        </Btn>
        <Sep />
        <Btn label="Select and read" active={tools.mode === "select"} onClick={() => tools.setMode("select")}>
          <MousePointer2 size={17} />
        </Btn>
        <Btn label="Lasso: select ink to move or delete" active={tools.mode === "lasso"} onClick={() => tools.setMode("lasso")}>
          <Lasso size={17} />
        </Btn>
        <Btn label="Eraser" active={tools.mode === "eraser"} onClick={() => tools.setMode("eraser")} tall>
          <EraserGlyph />
        </Btn>
        <Sep />
        {tools.slots.map((s) => {
          const on = tools.mode === "pen" && tools.slotId === s.id;
          return (
            <Btn
              key={s.id}
              label={`${s.tool === "highlighter" ? "Highlighter" : s.tool === "pencil" ? "Pencil" : "Pen"}${on ? " (tap again for colour and size)" : ""}`}
              active={on}
              tall
              onClick={() => {
                if (on) setEditing((e) => (e === s.id ? null : s.id));
                else {
                  tools.pickSlot(s.id);
                  setEditing(null);
                }
              }}
            >
              <PenGlyph tool={s.tool} color={s.color} />
            </Btn>
          );
        })}
        {touchDevice && (
          <>
            <Sep />
            <Btn
              label={tools.fingerDraws ? "Fingers write (tap so fingers scroll)" : "Fingers scroll, stylus writes"}
              active={!tools.fingerDraws}
              onClick={() => tools.setFingerDraws(!tools.fingerDraws)}
            >
              <Hand size={17} />
            </Btn>
          </>
        )}
        {hasSelection && (
          <>
            <Sep />
            <Btn label="Delete selected ink" onClick={onDeleteSelection}>
              <Trash size={16} className="text-danger" />
            </Btn>
          </>
        )}
        <Sep />
        <Btn label="Close notebook" onClick={onClose}>
          <X size={18} />
        </Btn>
      </div>

      {editSlot && tools.mode === "pen" && tools.slotId === editSlot.id && (
        <SlotEditor slot={editSlot} onChange={(patch) => tools.updateSlot(editSlot.id, patch)} onDone={() => setEditing(null)} />
      )}
    </div>
  );
}

function SlotEditor({
  slot,
  onChange,
  onDone,
}: {
  slot: PenSlot;
  onChange: (p: Partial<Pick<PenSlot, "color" | "width">>) => void;
  onDone: () => void;
}) {
  const widths = WIDTHS[slot.tool];
  return (
    <div className="animate-fade-up pointer-events-auto rounded-xl border border-line bg-surface p-3 shadow-pop">
      <p className="mb-2 text-[12px] font-medium text-ink-2">Thickness</p>
      <div className="mb-3 flex items-center gap-1">
        {widths.map((w, i) => (
          <button
            key={w}
            type="button"
            aria-label={`Thickness ${i + 1}`}
            aria-pressed={slot.width === w}
            onClick={() => onChange({ width: w })}
            className={cn("grid h-9 w-9 place-items-center rounded-lg", slot.width === w ? "bg-accent-soft" : "hover:bg-surface-2")}
          >
            <span
              className="block rounded-full"
              style={{
                width: 4 + i * 4,
                height: slot.tool === "highlighter" ? 6 + i * 3 : 4 + i * 4,
                background: slot.color,
                opacity: slot.tool === "highlighter" ? 0.6 : 1,
              }}
            />
          </button>
        ))}
      </div>
      <p className="mb-2 text-[12px] font-medium text-ink-2">Colour</p>
      <div className="flex max-w-[260px] flex-wrap gap-1.5">
        {COLORS[slot.tool].map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Colour ${c}`}
            aria-pressed={slot.color === c}
            onClick={() => onChange({ color: c })}
            className={cn("h-7 w-7 rounded-full border border-black/10", slot.color === c && "ring-2 ring-accent ring-offset-2 ring-offset-surface")}
            style={{ background: c }}
          />
        ))}
        <label className="relative grid h-7 w-7 cursor-pointer place-items-center rounded-full border border-dashed border-line-strong text-[13px] text-ink-3" title="Custom colour">
          +
          <input
            type="color"
            aria-label="Custom colour"
            value={slot.color}
            onChange={(e) => onChange({ color: e.target.value })}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
      </div>
      <div className="mt-3 text-right">
        <button type="button" onClick={onDone} className="text-[13px] text-accent">
          Done
        </button>
      </div>
    </div>
  );
}

function Btn({
  label,
  active,
  disabled,
  tall,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  tall?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-2 transition disabled:opacity-35",
        active ? "bg-accent-soft text-ink" : "hover:bg-surface-2 hover:text-ink",
        tall && "overflow-hidden",
      )}
    >
      <span className={cn("grid place-items-center transition-transform", tall && (active ? "translate-y-0.5" : "translate-y-2"))}>{children}</span>
    </button>
  );
}

function Sep() {
  return <span className="mx-0.5 h-5 w-px shrink-0 bg-line" aria-hidden />;
}

/** A pen standing nib-up, its tip and band in the ink colour. */
function PenGlyph({ tool, color }: { tool: InkTool; color: string }) {
  if (tool === "highlighter") {
    return (
      <svg width="18" height="28" viewBox="0 0 18 28" aria-hidden>
        <path d="M5 2h8l1 3H4z" fill={color} stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
        <path d="M4 5h10v6l1 2v14H3V13l1-2z" fill="var(--surface)" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        <rect x="3.6" y="15" width="10.8" height="4" fill={color} />
      </svg>
    );
  }
  if (tool === "pencil") {
    return (
      <svg width="18" height="28" viewBox="0 0 18 28" aria-hidden>
        <path d="M9 1.5 6.6 6h4.8z" fill={color} />
        <path d="M5 10 6.6 6h4.8L13 10z" fill="#e8c9a0" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
        <path d="M5 10h8v17H5z" fill="var(--surface)" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M9 10v17" stroke="currentColor" strokeWidth="0.6" opacity="0.5" />
      </svg>
    );
  }
  return (
    <svg width="18" height="28" viewBox="0 0 18 28" aria-hidden>
      <path d="M9 1 6 7h6z" fill={color} stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M5 11 6 7h6l1 4z" fill="var(--surface)" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M4.5 11h9v16h-9z" fill="var(--surface)" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <rect x="5.1" y="13" width="7.8" height="5" fill={color} />
    </svg>
  );
}

function EraserGlyph() {
  return (
    <svg width="18" height="28" viewBox="0 0 18 28" aria-hidden>
      <path d="M4.5 3h9v6h-9z" fill="#f4b4c4" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M4.5 9h9v18h-9z" fill="var(--surface)" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <rect x="5.1" y="12" width="7.8" height="4" fill="#f4b4c4" />
    </svg>
  );
}
