"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import type { GraphEdge, GraphNode } from "@/lib/vault/index";

type SimNode = GraphNode & SimulationNodeDatum;
type SimLink = SimulationLinkDatum<SimNode>;

const radius = (n: GraphNode) => (n.kind === "tag" ? 4 : 5) + Math.min(9, Math.sqrt(n.degree) * 2.2);

function cssVar(name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/**
 * Force-directed graph of notes, papers and tags (like Obsidian's graph view).
 * Drag nodes, pan with one finger, pinch or wheel to zoom, tap a node to select it.
 */
export function GraphCanvas({
  nodes,
  edges,
  focus,
  selected,
  onSelect,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  focus?: string | null;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sim = useRef<Simulation<SimNode, SimLink> | null>(null);
  const view = useRef({ x: 0, y: 0, k: 1 });
  const fitted = useRef(false);
  const draw = useRef<() => void>(() => {});
  const selRef = useRef(selected);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const neighbours = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const e of edges) {
      if (!m.has(e.source)) m.set(e.source, new Set());
      if (!m.has(e.target)) m.set(e.target, new Set());
      m.get(e.source)!.add(e.target);
      m.get(e.target)!.add(e.source);
    }
    return m;
  }, [edges]);

  useEffect(() => {
    selRef.current = selected;
    draw.current();
  }, [selected]);

  // Size the canvas to its box.
  useEffect(() => {
    const el = canvas.current!;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ w: Math.round(width), h: Math.round(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Simulation + drawing.
  useEffect(() => {
    const el = canvas.current;
    if (!el || !size.w || !size.h) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = size.w * dpr;
    el.height = size.h * dpr;
    const ctx = el.getContext("2d")!;
    const colors = {
      note: cssVar("--accent", "#2d6a4f"),
      paper: cssVar("--ink-2", "#4c5a52"),
      tag: cssVar("--heat-3", "#26a641"),
      missing: cssVar("--ink-3", "#7d8a82"),
      edge: cssVar("--line-strong", "#c9d3c4"),
      ink: cssVar("--ink", "#1b2420"),
      bg: cssVar("--surface", "#fcfdfa"),
    };

    // Keep positions across re-renders (e.g. toggling filters).
    const prev = new Map((sim.current?.nodes() ?? []).map((n) => [n.id, n]));
    const simNodes: SimNode[] = nodes.map((n) => {
      const p = prev.get(n.id);
      return { ...n, x: p?.x, y: p?.y, vx: p?.vx, vy: p?.vy };
    });
    const simLinks: SimLink[] = edges.map((e) => ({ source: e.source, target: e.target }));
    sim.current?.stop();
    const s = forceSimulation(simNodes)
      .force("link", forceLink<SimNode, SimLink>(simLinks).id((d) => d.id).distance(55).strength(0.5))
      .force("charge", forceManyBody().strength(-140).distanceMax(400))
      .force("center", forceCenter(0, 0))
      .force("collide", forceCollide<SimNode>((d) => radius(d) + 3))
      .force("x", forceX().strength(0.05))
      .force("y", forceY().strength(0.05));
    sim.current = s;

    const fit = () => {
      if (!simNodes.length) return;
      const xs = simNodes.map((n) => n.x ?? 0);
      const ys = simNodes.map((n) => n.y ?? 0);
      const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const k = Math.min(2, Math.max(0.2, Math.min((size.w - 60) / (maxX - minX || 1), (size.h - 60) / (maxY - minY || 1))));
      view.current = { k, x: size.w / 2 - ((minX + maxX) / 2) * k, y: size.h / 2 - ((minY + maxY) / 2) * k };
    };
    if (!fitted.current) view.current = { x: size.w / 2, y: size.h / 2, k: 1 };

    const paint = () => {
      const { x, y, k } = view.current;
      const sel = selRef.current ?? focus ?? null;
      const near = sel ? neighbours.get(sel) : null;
      const lit = (id: string) => !sel || id === sel || !!near?.has(id);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(k, k);
      ctx.lineWidth = 1 / k;
      for (const l of simLinks) {
        const a = l.source as SimNode;
        const b = l.target as SimNode;
        const on = sel && (a.id === sel || b.id === sel);
        ctx.strokeStyle = on ? colors.note : colors.edge;
        ctx.globalAlpha = sel && !on ? 0.25 : on ? 0.9 : 0.7;
        ctx.beginPath();
        ctx.moveTo(a.x!, a.y!);
        ctx.lineTo(b.x!, b.y!);
        ctx.stroke();
      }
      for (const n of simNodes) {
        const r = radius(n);
        ctx.globalAlpha = lit(n.id) ? 1 : 0.25;
        ctx.beginPath();
        if (n.kind === "paper") ctx.rect(n.x! - r * 0.85, n.y! - r * 0.85, r * 1.7, r * 1.7);
        else ctx.arc(n.x!, n.y!, r, 0, Math.PI * 2);
        if (n.kind === "missing") {
          ctx.strokeStyle = colors.missing;
          ctx.lineWidth = 1.5 / k;
          ctx.stroke();
        } else {
          ctx.fillStyle = colors[n.kind];
          ctx.fill();
        }
        if (n.id === sel) {
          ctx.strokeStyle = colors.ink;
          ctx.lineWidth = 2 / k;
          ctx.stroke();
        }
      }
      ctx.restore();
      // Labels in screen space so they stay readable at any zoom.
      ctx.font = "12px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      for (const n of simNodes) {
        const show = (sel ? lit(n.id) : k > 0.75 || n.degree >= 3) || n.id === focus;
        if (!show) continue;
        const sx = x + n.x! * k;
        const sy = y + n.y! * k + radius(n) * k + 4;
        if (sx < -100 || sx > size.w + 100 || sy < -20 || sy > size.h + 20) continue;
        const label = n.label.length > 32 ? n.label.slice(0, 31) + "…" : n.label;
        ctx.globalAlpha = sel && !lit(n.id) ? 0.3 : 1;
        ctx.lineWidth = 3;
        ctx.strokeStyle = colors.bg;
        ctx.strokeText(label, sx, sy);
        ctx.fillStyle = colors.ink;
        ctx.fillText(label, sx, sy);
      }
      ctx.globalAlpha = 1;
    };
    draw.current = paint;
    s.on("tick", () => {
      if (!fitted.current && s.alpha() < 0.3) {
        fit();
        fitted.current = true;
      }
      paint();
    });
    return () => {
      s.stop();
    };
  }, [nodes, edges, size, neighbours, focus]);

  // Gestures: drag node, pan, pinch, wheel, tap to select.
  useEffect(() => {
    const el = canvas.current!;
    const pts = new Map<number, { x: number; y: number }>();
    let drag: SimNode | null = null;
    let start: { x: number; y: number; t: number } | null = null;
    let moved = false;
    let pinch: { d: number; k: number; mx: number; my: number; vx: number; vy: number } | null = null;

    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const toWorld = (p: { x: number; y: number }) => {
      const { x, y, k } = view.current;
      return { x: (p.x - x) / k, y: (p.y - y) / k };
    };
    const hit = (p: { x: number; y: number }) => {
      const w = toWorld(p);
      const { k } = view.current;
      let best: SimNode | null = null;
      let bestD = Infinity;
      for (const n of sim.current?.nodes() ?? []) {
        const d = Math.hypot(n.x! - w.x, n.y! - w.y);
        if (d < Math.max(radius(n) + 6 / k, 16 / k) && d < bestD) {
          best = n;
          bestD = d;
        }
      }
      return best;
    };
    const zoomAt = (px: number, py: number, k2: number) => {
      const v = view.current;
      const k = Math.min(4, Math.max(0.15, k2));
      view.current = { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
      draw.current();
    };

    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      const p = local(e);
      pts.set(e.pointerId, p);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: view.current.k, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, vx: view.current.x, vy: view.current.y };
        if (drag) {
          drag.fx = drag.fy = null;
          drag = null;
        }
        return;
      }
      start = { ...p, t: Date.now() };
      moved = false;
      const n = hit(p);
      if (n) {
        drag = n;
        n.fx = n.x;
        n.fy = n.y;
      }
    };
    const move = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      const p = local(e);
      const last = pts.get(e.pointerId)!;
      pts.set(e.pointerId, p);
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const k = Math.min(4, Math.max(0.15, (pinch.k * d) / pinch.d));
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        view.current = { k, x: mx - ((pinch.mx - pinch.vx) / pinch.k) * k, y: my - ((pinch.my - pinch.vy) / pinch.k) * k };
        draw.current();
        return;
      }
      if (start && Math.hypot(p.x - start.x, p.y - start.y) > 6) moved = true;
      if (!moved) return;
      if (drag) {
        const w = toWorld(p);
        drag.fx = w.x;
        drag.fy = w.y;
        sim.current?.alphaTarget(0.25).restart();
      } else {
        view.current = { ...view.current, x: view.current.x + p.x - last.x, y: view.current.y + p.y - last.y };
        draw.current();
      }
    };
    const up = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (drag) {
        drag.fx = drag.fy = null;
        sim.current?.alphaTarget(0);
      }
      if (p && start && !moved && Date.now() - start.t < 500) onSelect(hit(p)?.id ?? null);
      drag = null;
      start = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, view.current.k * Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
    };
  }, [onSelect]);

  return <canvas ref={canvas} className="h-full w-full touch-none select-none" aria-label="Graph of your notes and papers" role="img" />;
}
