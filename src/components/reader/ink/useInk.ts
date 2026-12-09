"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadInk, saveInkPage } from "@/lib/data/ink";
import type { InkStroke, InkTool } from "@/lib/types";

type PageMap = Map<number, InkStroke[]>;
interface Step {
  before: PageMap;
  after: PageMap;
}

export interface InkStore {
  loaded: boolean;
  pages: PageMap;
  /** Replace the strokes of some pages as one undoable step. */
  commit: (changes: PageMap) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/** The ink of one paper, with undo/redo. Every change is written through to the local DB (and synced). */
export function useInk(paperId: string): InkStore {
  const [pages, setPages] = useState<PageMap>(() => new Map());
  const [loaded, setLoaded] = useState(false);
  const [hist, setHist] = useState<{ undo: Step[]; redo: Step[] }>({ undo: [], redo: [] });
  const pagesRef = useRef(pages);
  const writes = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let alive = true;
    void loadInk(paperId).then((m) => {
      if (!alive) return;
      pagesRef.current = m;
      setPages(m);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [paperId]);

  const apply = useCallback(
    (changes: PageMap) => {
      const next = new Map(pagesRef.current);
      for (const [p, strokes] of changes) next.set(p, strokes);
      pagesRef.current = next;
      setPages(next);
      // Serialise writes so two quick strokes never race to create the same page row.
      for (const [p, strokes] of changes) {
        writes.current = writes.current.then(() => saveInkPage(paperId, p, strokes)).catch((e) => console.warn("ink save failed", e));
      }
    },
    [paperId],
  );

  const commit = useCallback(
    (changes: PageMap) => {
      const before: PageMap = new Map();
      for (const p of changes.keys()) before.set(p, pagesRef.current.get(p) ?? []);
      apply(changes);
      setHist((h) => ({ undo: [...h.undo.slice(-199), { before, after: changes }], redo: [] }));
    },
    [apply],
  );

  const undo = useCallback(() => {
    const step = hist.undo[hist.undo.length - 1];
    if (!step) return;
    apply(step.before);
    setHist({ undo: hist.undo.slice(0, -1), redo: [...hist.redo, step] });
  }, [hist, apply]);

  const redo = useCallback(() => {
    const step = hist.redo[hist.redo.length - 1];
    if (!step) return;
    apply(step.after);
    setHist({ undo: [...hist.undo, step], redo: hist.redo.slice(0, -1) });
  }, [hist, apply]);

  return { loaded, pages, commit, undo, redo, canUndo: hist.undo.length > 0, canRedo: hist.redo.length > 0 };
}

/* ---------- Tools ---------- */

export type InkMode = "select" | "lasso" | "eraser" | "pen";

export interface PenSlot {
  id: string;
  tool: InkTool;
  color: string;
  /** PDF points. */
  width: number;
}

export const WIDTHS: Record<InkTool, number[]> = {
  pencil: [0.8, 1.2, 1.8, 2.6, 3.6],
  pen: [1, 1.5, 2.2, 3.2, 4.5],
  highlighter: [6, 9, 12, 16, 22],
};

export const COLORS: Record<InkTool, string[]> = {
  pencil: ["#6b7280", "#111827", "#92400e"],
  pen: ["#111827", "#dc2626", "#2563eb", "#1e3a8a", "#16a34a", "#7c3aed", "#ea580c", "#db2777"],
  highlighter: ["#facc15", "#4ade80", "#f472b6", "#60a5fa", "#fb923c"],
};

const DEFAULT_SLOTS: PenSlot[] = [
  { id: "pencil", tool: "pencil", color: "#6b7280", width: 1.2 },
  { id: "black", tool: "pen", color: "#111827", width: 1.5 },
  { id: "red", tool: "pen", color: "#dc2626", width: 1.5 },
  { id: "blue", tool: "pen", color: "#2563eb", width: 1.5 },
  { id: "yellow", tool: "highlighter", color: "#facc15", width: 12 },
  { id: "navy", tool: "pen", color: "#1e3a8a", width: 1.5 },
  { id: "green", tool: "pen", color: "#16a34a", width: 1.5 },
];

export interface InkTools {
  mode: InkMode;
  slots: PenSlot[];
  slotId: string;
  slot: PenSlot;
  /** Fingers draw (true) or scroll (false; set automatically once a stylus is used). */
  fingerDraws: boolean;
  setMode: (m: InkMode) => void;
  pickSlot: (id: string) => void;
  updateSlot: (id: string, patch: Partial<Pick<PenSlot, "color" | "width">>) => void;
  setFingerDraws: (v: boolean) => void;
}

const KEY = "pp-ink-tools";

/** Pen tray settings, remembered on this device. */
export function useInkTools(): InkTools {
  const [state, setState] = useState(() => {
    const fallback = { mode: "pen" as InkMode, slots: DEFAULT_SLOTS, slotId: "black", fingerDraws: true };
    if (typeof localStorage === "undefined") return fallback;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
      if (!saved || !Array.isArray(saved.slots)) return fallback;
      const slots = DEFAULT_SLOTS.map((d) => ({ ...d, ...saved.slots.find((s: PenSlot) => s?.id === d.id), id: d.id, tool: d.tool }));
      return { ...fallback, slots, slotId: slots.some((s) => s.id === saved.slotId) ? saved.slotId : "black", fingerDraws: saved.fingerDraws !== false };
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ slots: state.slots, slotId: state.slotId, fingerDraws: state.fingerDraws }));
    } catch {
      /* private mode */
    }
  }, [state.slots, state.slotId, state.fingerDraws]);

  const slot = state.slots.find((s) => s.id === state.slotId) ?? state.slots[1];
  return {
    ...state,
    slot,
    setMode: (mode) => setState((s) => ({ ...s, mode })),
    pickSlot: (slotId) => setState((s) => ({ ...s, slotId, mode: "pen" })),
    updateSlot: (id, patch) => setState((s) => ({ ...s, slots: s.slots.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
    setFingerDraws: (fingerDraws) => setState((s) => ({ ...s, fingerDraws })),
  };
}
