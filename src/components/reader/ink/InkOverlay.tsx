"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { uuid } from "@/lib/db/ids";
import { strokeHit, strokeInLasso, strokesBox, thinPoints, translateStroke, type Box } from "@/lib/ink/geometry";
import type { InkStroke } from "@/lib/types";
import type { InkStore, InkTools } from "./useInk";

/** Where each PDF page sits inside the scrolling content (CSS px). */
export interface InkGeometry {
  scale: number;
  tops: number[];
  heights: number[];
  pageLeft: (index: number) => number;
}

/** Lassoed strokes: page number → stroke ids. */
export type InkSelection = Map<number, Set<string>>;

const ERASER_RADIUS_PX = 10;

/**
 * One canvas pinned over the visible part of the PDF scroller. It draws the
 * ink of the pages on screen and, in notebook mode, turns pointer input into
 * strokes. Ink is stored per page in PDF points, so it stays attached to the
 * paper at any zoom level, including ink written in the margins.
 */
export function InkOverlay({
  scroller,
  geo,
  store,
  tools,
  active,
  dark,
  selection,
  onSelection,
}: {
  scroller: RefObject<HTMLDivElement | null>;
  geo: InkGeometry;
  store: InkStore;
  tools: InkTools;
  /** Notebook mode on: input draws instead of scrolling/selecting text. */
  active: boolean;
  dark: boolean;
  selection: InkSelection | null;
  onSelection: (s: InkSelection | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The scroller element, mirrored into a local ref so memoised drawing can read it. */
  const scrollEl = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ w: 0, h: 0 });
  const live = useRef<{ page: number; stroke: InkStroke } | null>(null);
  const erased = useRef<InkSelection>(new Map());
  const lasso = useRef<number[] | null>(null); // content px
  const drag = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const hover = useRef<{ x: number; y: number } | null>(null); // content px, for the eraser ring
  const touches = useRef(new Set<number>());
  const raf = useRef(0);

  const mode = tools.mode;
  const interactive = active && mode !== "select";

  useLayoutEffect(() => {
    const el = scroller.current;
    scrollEl.current = el;
    if (!el) return;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); // fires once right away with the current size
    return () => ro.disconnect();
  }, [scroller]);

  /** Union box of the selection in content px. */
  const selectionBox = useCallback((): Box | null => {
    if (!selection?.size) return null;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const [p, ids] of selection) {
      const i = p - 1;
      if (geo.tops[i] === undefined) continue;
      const b = strokesBox((store.pages.get(p) ?? []).filter((s) => ids.has(s.id)));
      if (!b) continue;
      const left = geo.pageLeft(i);
      x0 = Math.min(x0, left + b.x * geo.scale);
      y0 = Math.min(y0, geo.tops[i] + b.y * geo.scale);
      x1 = Math.max(x1, left + (b.x + b.w) * geo.scale);
      y1 = Math.max(y1, geo.tops[i] + (b.y + b.h) * geo.scale);
    }
    return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }, [selection, store.pages, geo]);

  const draw = useCallback(() => {
    const c = canvas.current;
    const el = scrollEl.current;
    if (!c || !el || !view.w) return;
    const dpr = window.devicePixelRatio || 1;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    const sx = el.scrollLeft;
    const sy = el.scrollTop;
    ctx.setTransform(dpr, 0, 0, dpr, -sx * dpr, -sy * dpr); // draw in content px
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Pages near the viewport (ink can spill a little beyond its page).
    const n = geo.tops.length;
    let first = 0;
    while (first < n - 1 && geo.tops[first + 1] < sy) first++;
    let last = first;
    while (last < n - 1 && geo.tops[last + 1] < sy + view.h) last++;
    first = Math.max(0, first - 1);
    last = Math.min(n - 1, last + 1);

    const d = drag.current;
    const paint = (s: InkStroke, i: number, ox = 0, oy = 0) => {
      const p = s.pts;
      if (p.length < 2) return;
      const left = geo.pageLeft(i) + ox;
      const top = geo.tops[i] + oy;
      const k = geo.scale;
      ctx.globalAlpha = s.tool === "highlighter" ? 0.38 : s.tool === "pencil" ? 0.82 : 1;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = Math.max(0.6, s.width * k);
      ctx.lineCap = s.tool === "highlighter" ? "square" : "round";
      ctx.beginPath();
      ctx.moveTo(left + p[0] * k, top + p[1] * k);
      if (p.length === 2) ctx.lineTo(left + p[0] * k + 0.01, top + p[1] * k);
      else if (p.length === 4) ctx.lineTo(left + p[2] * k, top + p[3] * k);
      else {
        // Smooth through midpoints.
        for (let j = 2; j < p.length - 2; j += 2) {
          const mx = (p[j] + p[j + 2]) / 2;
          const my = (p[j + 1] + p[j + 3]) / 2;
          ctx.quadraticCurveTo(left + p[j] * k, top + p[j + 1] * k, left + mx * k, top + my * k);
        }
        ctx.lineTo(left + p[p.length - 2] * k, top + p[p.length - 1] * k);
      }
      ctx.stroke();
    };

    // Highlighters first so pen ink stays crisp on top.
    for (const pass of ["highlighter", "ink"] as const) {
      for (let i = first; i <= last; i++) {
        const page = i + 1;
        const gone = erased.current.get(page);
        const sel = selection?.get(page);
        for (const s of store.pages.get(page) ?? []) {
          if ((s.tool === "highlighter") !== (pass === "highlighter") || gone?.has(s.id)) continue;
          if (d && sel?.has(s.id)) paint(s, i, d.dx, d.dy);
          else paint(s, i);
        }
      }
      const l = live.current;
      if (l && (l.stroke.tool === "highlighter") === (pass === "highlighter")) paint(l.stroke, l.page - 1);
    }
    ctx.globalAlpha = 1;

    // Lasso loop
    const loop = lasso.current;
    if (loop && loop.length >= 4) {
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(loop[0], loop[1]);
      for (let j = 2; j < loop.length; j += 2) ctx.lineTo(loop[j], loop[j + 1]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Selection box
    const box = selectionBox();
    if (box) {
      const pad = 6;
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(box.x - pad + (d?.dx ?? 0), box.y - pad + (d?.dy ?? 0), box.w + pad * 2, box.h + pad * 2);
      ctx.setLineDash([]);
    }
    // Eraser ring
    const h = hover.current;
    if (h && interactive && mode === "eraser") {
      ctx.strokeStyle = "#6b7280";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(h.x, h.y, ERASER_RADIUS_PX, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, [view, geo, store.pages, selection, selectionBox, interactive, mode]);

  const schedule = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(draw);
  }, [draw]);

  // Backing store follows the viewport size.
  useEffect(() => {
    const c = canvas.current;
    if (!c || !view.w) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(view.w * dpr);
    c.height = Math.round(view.h * dpr);
    draw();
  }, [view, draw]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.addEventListener("scroll", schedule, { passive: true });
    schedule();
    return () => {
      el.removeEventListener("scroll", schedule);
      cancelAnimationFrame(raf.current);
    };
  }, [scroller, schedule]);

  // Leaving the lasso tool drops the selection.
  useEffect(() => {
    if (tools.mode !== "lasso" && selection) onSelection(null);
  }, [tools.mode, selection, onSelection]);

  /* ---------- input ---------- */

  const toContent = (e: { clientX: number; clientY: number }) => {
    const el = scroller.current!;
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left + el.scrollLeft, y: e.clientY - r.top + el.scrollTop };
  };
  const pageAt = (y: number) => {
    let i = 0;
    while (i < geo.tops.length - 1 && geo.tops[i + 1] <= y) i++;
    return i;
  };
  const toPage = (i: number, x: number, y: number): [number, number] => [
    (x - geo.pageLeft(i)) / geo.scale,
    (y - geo.tops[i]) / geo.scale,
  ];

  function eraseAt(x: number, y: number) {
    const i0 = pageAt(y);
    const r = ERASER_RADIUS_PX / geo.scale;
    let hit = false;
    for (let i = Math.max(0, i0 - 1); i <= Math.min(geo.tops.length - 1, i0 + 1); i++) {
      const [px, py] = toPage(i, x, y);
      for (const s of store.pages.get(i + 1) ?? []) {
        if (erased.current.get(i + 1)?.has(s.id) || !strokeHit(s, px, py, r)) continue;
        if (!erased.current.has(i + 1)) erased.current.set(i + 1, new Set());
        erased.current.get(i + 1)!.add(s.id);
        hit = true;
      }
    }
    if (hit) schedule();
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.pointerType === "pen" && tools.fingerDraws) tools.setFingerDraws(false);
    if (e.pointerType === "touch") {
      touches.current.add(e.pointerId);
      if (!tools.fingerDraws) return; // let the finger scroll
      if (touches.current.size > 1) {
        // Second finger: it's a pinch/scroll, not writing.
        live.current = null;
        lasso.current = null;
        erased.current = new Map();
        schedule();
        return;
      }
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = toContent(e);

    if (tools.mode === "eraser") {
      erased.current = new Map();
      eraseAt(x, y);
      return;
    }
    if (tools.mode === "lasso") {
      const box = selectionBox();
      if (box && x >= box.x - 10 && x <= box.x + box.w + 10 && y >= box.y - 10 && y <= box.y + box.h + 10) {
        drag.current = { x, y, dx: 0, dy: 0 };
        return;
      }
      onSelection(null);
      lasso.current = [x, y];
      schedule();
      return;
    }
    const i = pageAt(y);
    const slot = tools.slot;
    live.current = {
      page: i + 1,
      stroke: { id: uuid(), tool: slot.tool, color: slot.color, width: slot.width, pts: [...toPage(i, x, y)] },
    };
    schedule();
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const pos = toContent(e);
    if (tools.mode === "eraser" && e.pointerType === "mouse") {
      hover.current = pos;
      if (!e.buttons) schedule();
    }
    if (e.pointerType === "touch" && (!tools.fingerDraws || touches.current.size > 1)) return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const list = events.length ? events : [e.nativeEvent];
    if (drag.current) {
      drag.current.dx = pos.x - drag.current.x;
      drag.current.dy = pos.y - drag.current.y;
      schedule();
      return;
    }
    if (tools.mode === "eraser" && e.buttons) {
      for (const ev of list) {
        const p = toContent(ev);
        eraseAt(p.x, p.y);
      }
      return;
    }
    if (lasso.current) {
      lasso.current.push(pos.x, pos.y);
      schedule();
      return;
    }
    const l = live.current;
    if (!l) return;
    const i = l.page - 1;
    const pts = l.stroke.pts;
    for (const ev of list) {
      const c = toContent(ev);
      const [px, py] = toPage(i, c.x, c.y);
      if (Math.hypot(px - pts[pts.length - 2], py - pts[pts.length - 1]) * geo.scale >= 1) pts.push(px, py);
    }
    schedule();
  }

  function onPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    touches.current.delete(e.pointerId);
    // Eraser
    if (erased.current.size) {
      const changes = new Map<number, InkStroke[]>();
      for (const [p, ids] of erased.current) changes.set(p, (store.pages.get(p) ?? []).filter((s) => !ids.has(s.id)));
      erased.current = new Map();
      store.commit(changes);
      return;
    }
    // Move the selection
    const d = drag.current;
    if (d) {
      drag.current = null;
      if (selection && (Math.abs(d.dx) > 1 || Math.abs(d.dy) > 1)) {
        const dx = d.dx / geo.scale;
        const dy = d.dy / geo.scale;
        const changes = new Map<number, InkStroke[]>();
        for (const [p, ids] of selection) {
          changes.set(p, (store.pages.get(p) ?? []).map((s) => (ids.has(s.id) ? translateStroke(s, dx, dy) : s)));
        }
        store.commit(changes);
      } else schedule();
      return;
    }
    // Finish a lasso
    const loop = lasso.current;
    if (loop) {
      lasso.current = null;
      const sel: InkSelection = new Map();
      if (loop.length >= 6) {
        const i0 = pageAt(Math.min(...loop.filter((_, k) => k % 2 === 1)));
        const i1 = pageAt(Math.max(...loop.filter((_, k) => k % 2 === 1)));
        for (let i = Math.max(0, i0 - 1); i <= Math.min(geo.tops.length - 1, i1 + 1); i++) {
          const poly = loop.map((v, k) => (k % 2 ? (v - geo.tops[i]) / geo.scale : (v - geo.pageLeft(i)) / geo.scale));
          const ids = new Set((store.pages.get(i + 1) ?? []).filter((s) => strokeInLasso(s, poly)).map((s) => s.id));
          if (ids.size) sel.set(i + 1, ids);
        }
      }
      onSelection(sel.size ? sel : null);
      schedule();
      return;
    }
    // Finish a stroke
    const l = live.current;
    live.current = null;
    if (!l) return;
    const stroke = { ...l.stroke, pts: thinPoints(l.stroke.pts, 0.35 / Math.max(geo.scale, 0.1)) };
    store.commit(new Map([[l.page, [...(store.pages.get(l.page) ?? []), stroke]]]));
  }

  function onPointerCancel(e: React.PointerEvent<HTMLCanvasElement>) {
    touches.current.delete(e.pointerId);
    live.current = null;
    lasso.current = null;
    drag.current = null;
    erased.current = new Map();
    schedule();
  }

  return (
    <div style={{ position: "sticky", top: 0, left: 0, width: 0, height: 0, zIndex: 6 }}>
      <canvas
        ref={canvas}
        data-ink={interactive ? "active" : "idle"}
        aria-hidden={!interactive}
        aria-label={interactive ? "Writing area" : undefined}
        className={dark ? "ink-dark" : undefined}
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: view.w,
          height: view.h,
          pointerEvents: interactive ? "auto" : "none",
          touchAction: interactive && tools.fingerDraws ? "none" : "pan-x pan-y",
          cursor: !interactive ? undefined : tools.mode === "lasso" ? "crosshair" : tools.mode === "eraser" ? "none" : "crosshair",
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => {
          hover.current = null;
          schedule();
        }}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => interactive && e.preventDefault()}
      />
    </div>
  );
}
