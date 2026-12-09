/** Pure geometry for handwritten ink. Coordinates are PDF points unless noted. */
import type { InkStroke } from "../types";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Does a circle of `radius` at (x, y) touch the stroke? (The eraser.) */
export function strokeHit(s: InkStroke, x: number, y: number, radius: number): boolean {
  const r = radius + s.width / 2;
  const p = s.pts;
  if (p.length < 2) return false;
  if (p.length === 2) return Math.hypot(x - p[0], y - p[1]) <= r;
  for (let i = 2; i < p.length; i += 2) if (distToSegment(x, y, p[i - 2], p[i - 1], p[i], p[i + 1]) <= r) return true;
  return false;
}

/** Even-odd point-in-polygon; `poly` is flat [x, y, …]. */
export function pointInPolygon(x: number, y: number, poly: number[]): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2];
    const yi = poly[i * 2 + 1];
    const xj = poly[j * 2];
    const yj = poly[j * 2 + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A stroke is lassoed when most of its points fall inside the loop. */
export function strokeInLasso(s: InkStroke, poly: number[], share = 0.6): boolean {
  if (poly.length < 6 || s.pts.length < 2) return false;
  let inside = 0;
  const n = s.pts.length / 2;
  for (let i = 0; i < s.pts.length; i += 2) if (pointInPolygon(s.pts[i], s.pts[i + 1], poly)) inside++;
  return inside / n >= share;
}

export function strokesBox(strokes: InkStroke[]): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of strokes) {
    const r = s.width / 2;
    for (let i = 0; i < s.pts.length; i += 2) {
      x0 = Math.min(x0, s.pts[i] - r);
      x1 = Math.max(x1, s.pts[i] + r);
      y0 = Math.min(y0, s.pts[i + 1] - r);
      y1 = Math.max(y1, s.pts[i + 1] + r);
    }
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

export function translateStroke(s: InkStroke, dx: number, dy: number): InkStroke {
  return { ...s, pts: s.pts.map((v, i) => round1(v + (i % 2 ? dy : dx))) };
}

/** Drop points closer than `minDist` to the previous kept point (always keeps the last one). */
export function thinPoints(pts: number[], minDist: number): number[] {
  if (pts.length <= 4) return pts.map(round1);
  const out = [round1(pts[0]), round1(pts[1])];
  for (let i = 2; i < pts.length - 2; i += 2) {
    if (Math.hypot(pts[i] - out[out.length - 2], pts[i + 1] - out[out.length - 1]) >= minDist) out.push(round1(pts[i]), round1(pts[i + 1]));
  }
  out.push(round1(pts[pts.length - 2]), round1(pts[pts.length - 1]));
  return out;
}

/** Merge the ink rows for one page (two devices may each have started the page). */
export function mergeStrokes(lists: InkStroke[][]): InkStroke[] {
  const seen = new Set<string>();
  const out: InkStroke[] = [];
  for (const list of lists) for (const s of list) if (!seen.has(s.id)) {
    seen.add(s.id);
    out.push(s);
  }
  return out;
}
