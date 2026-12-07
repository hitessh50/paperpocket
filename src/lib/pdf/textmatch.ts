import type { NormRect } from "../types";

/**
 * Locate a passage inside a rendered PDF.js text layer and return its
 * rectangles normalised to the page box. Whitespace is ignored when matching,
 * because PDF text runs rarely preserve spaces faithfully.
 */
export function findTextRects(pageEl: HTMLElement, textLayer: HTMLElement, query: string): NormRect[] | null {
  const needle = query.replace(/\s+/g, "").toLowerCase();
  if (needle.length < 2) return null;
  const walker = document.createTreeWalker(textLayer, NodeFilter.SHOW_TEXT);
  const map: { node: Text; offset: number }[] = [];
  let hay = "";
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const t = n.data;
    for (let i = 0; i < t.length; i++) {
      if (/\s/.test(t[i])) continue;
      hay += t[i].toLowerCase();
      map.push({ node: n, offset: i });
    }
  }
  const at = hay.indexOf(needle);
  if (at < 0) return null;
  const start = map[at];
  const end = map[at + needle.length - 1];
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset + 1);
  return clientRectsToNorm(pageEl, [...range.getClientRects()]);
}

/** Convert viewport rects to page-relative 0..1 rects, merging fragments on the same line. */
export function clientRectsToNorm(pageEl: HTMLElement, rects: DOMRect[]): NormRect[] {
  const box = pageEl.getBoundingClientRect();
  const out: NormRect[] = [];
  const sorted = rects
    .filter((r) => r.width > 0.5 && r.height > 0.5)
    .filter((r) => r.bottom > box.top && r.top < box.bottom && r.right > box.left && r.left < box.right)
    .sort((a, b) => a.top - b.top || a.left - b.left);
  for (const r of sorted) {
    const x = (Math.max(r.left, box.left) - box.left) / box.width;
    const y = (Math.max(r.top, box.top) - box.top) / box.height;
    const w = (Math.min(r.right, box.right) - Math.max(r.left, box.left)) / box.width;
    const h = (Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top)) / box.height;
    const last = out[out.length - 1];
    // Same line (vertical overlap) and touching/overlapping horizontally → merge.
    if (last && Math.abs(last.y - y) < h * 0.5 && x <= last.x + last.w + 0.01) {
      const right = Math.max(last.x + last.w, x + w);
      const bottom = Math.max(last.y + last.h, y + h);
      last.x = Math.min(last.x, x);
      last.y = Math.min(last.y, y);
      last.w = right - last.x;
      last.h = bottom - last.y;
    } else out.push({ x, y, w, h });
  }
  return out.map((r) => ({
    x: round(r.x),
    y: round(r.y),
    w: round(r.w),
    h: round(r.h),
  }));
}

const round = (n: number) => Math.round(n * 10000) / 10000;

/** Character ranges of `query` inside `text`, tolerant to whitespace differences. */
export function findRanges(text: string, query: string): [number, number][] {
  const q = query.trim();
  if (q.length < 2) return [];
  const pattern = q
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s*");
  const re = new RegExp(pattern, "gi");
  const out: [number, number][] = [];
  for (const m of text.matchAll(re)) {
    if (m[0].length === 0) break;
    out.push([m.index!, m.index! + m[0].length]);
  }
  return out;
}

/** Search hits across extracted pages, with a snippet for each. */
export function searchPages(pages: string[], query: string, limit = 200) {
  const hits: { page: number; index: number; snippet: string; start: number; end: number }[] = [];
  pages.forEach((text, i) => {
    for (const [s, e] of findRanges(text, query)) {
      if (hits.length >= limit) return;
      const a = Math.max(0, s - 60);
      const b = Math.min(text.length, e + 80);
      hits.push({
        page: i + 1,
        index: hits.length,
        snippet: (a > 0 ? "…" : "") + text.slice(a, b).replace(/\s+/g, " ") + (b < text.length ? "…" : ""),
        start: s - a + (a > 0 ? 1 : 0),
        end: e - a + (a > 0 ? 1 : 0),
      });
    }
  });
  return hits;
}
