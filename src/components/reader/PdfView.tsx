"use client";
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { loadPdfjs, type PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { clientRectsToNorm, findTextRects } from "@/lib/pdf/textmatch";
import type { Highlight, NormRect } from "@/lib/types";
import { cn } from "@/components/ui/cn";
import type { InkGeometry } from "./ink/InkOverlay";

export interface SelectionInfo {
  page: number;
  text: string;
  rects: NormRect[];
  /** Viewport rectangle of the selection, for positioning the toolbar. */
  anchor: { top: number; bottom: number; left: number; right: number };
}

export interface ViewerHandle {
  goToPage: (page: number, offset?: number, smooth?: boolean) => void;
  flashHighlight: (id: string) => void;
  showSearchHit: (page: number, query: string) => void;
}

interface Props {
  doc: PDFDocumentProxy;
  highlights: Highlight[];
  /** Highlights that have saved AI answers (drawn with a ✦ marker). */
  aiHighlightIds?: Set<string>;
  zoom: number;
  onZoom: (z: number) => void;
  initialPage: number;
  initialOffset: number;
  onPosition: (page: number, offset: number) => void;
  onSelection: (s: SelectionInfo | null) => void;
  onHighlightTap: (id: string) => void;
  onTap: () => void;
  onScrollDir: (dir: "up" | "down") => void;
  /** Notebook layout: pages on lined paper with a writing margin to their right. */
  notebook?: boolean;
  /** Drawn over the pages (the ink layer), given where every page sits. */
  renderOverlay?: (geo: InkGeometry, scroller: RefObject<HTMLDivElement | null>) => ReactNode;
}

interface Size {
  w: number;
  h: number;
}

const GAP = 14;
const PAD_TOP = 64;
const PAD_BOTTOM = 120;
const MAX_CANVAS_PIXELS = 12_000_000;
export const ZOOM_MIN = 0.6;
export const ZOOM_MAX = 4;
/** Notebook mode: space left of the page (with the red margin rule). */
const NB_LEFT = 44;
/** Notebook mode: one ruled line every this many PDF points. */
const NB_LINE_PT = 26;

export const PdfView = forwardRef<ViewerHandle, Props>(function PdfView(props, ref) {
  const { doc, highlights, aiHighlightIds, zoom, onZoom, initialPage, initialOffset, onPosition, onSelection, onHighlightTap, onTap, onScrollDir, notebook = false, renderOverlay } =
    props;
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<Size[] | null>(null);
  const [width, setWidth] = useState(0);
  const [visible, setVisible] = useState<Set<number>>(() => new Set([initialPage]));
  const [searchHit, setSearchHit] = useState<{ page: number; query: string; nonce: number } | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const position = useRef({ page: initialPage, offset: initialOffset });
  const restored = useRef(false);
  const anchor = useRef<{ fx: number; fy: number; sx: number; sy: number; r: number } | null>(null);

  // Page sizes at scale 1 (all pages, so the scroll height is right from the start).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const out: Size[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const p = await doc.getPage(i);
        const vp = p.getViewport({ scale: 1 });
        out.push({ w: vp.width, h: vp.height });
      }
      if (!cancelled) setSizes(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [doc]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Fit-to-width (capped for comfortable line lengths on desktop) × user zoom.
  const baseScale = useMemo(() => {
    if (!sizes || !width) return 1;
    const maxW = Math.max(...sizes.map((s) => s.w));
    if (notebook) {
      // Wide screens: page on the left, lined writing space on the right.
      // Phones: page fits the screen; the writing margin is a swipe to the right.
      const avail = width >= 900 ? Math.min((width - NB_LEFT) * 0.64, 880) : width - NB_LEFT - 8;
      return avail / maxW;
    }
    const avail = Math.min(width - (width < 640 ? 12 : 48), 880);
    return avail / maxW;
  }, [sizes, width, notebook]);
  const scale = baseScale * zoom;
  const maxPageW = sizes ? Math.max(...sizes.map((s) => s.w)) * scale : 0;
  /** Notebook mode: full width of the lined sheet. */
  const sheetWidth = Math.max(width, NB_LEFT + maxPageW + Math.max(maxPageW * 0.6, 260));

  const tops = useMemo(() => {
    if (!sizes) return [];
    const t: number[] = [];
    let y = PAD_TOP;
    for (const s of sizes) {
      t.push(y);
      y += s.h * scale + GAP;
    }
    t.push(y);
    return t;
  }, [sizes, scale]);
  const totalHeight = tops.length ? tops[tops.length - 1] + PAD_BOTTOM : 0;

  const geo = useMemo<InkGeometry>(
    () => ({
      scale,
      tops,
      heights: (sizes ?? []).map((s) => s.h * scale),
      pageLeft: (i) => {
        if (notebook) return NB_LEFT;
        const w = (sizes?.[i]?.w ?? 0) * scale;
        return (Math.max(w + 24, width) - w) / 2;
      },
    }),
    [scale, tops, sizes, notebook, width],
  );

  const scrollToPos = useCallback(
    (page: number, offset: number, smooth = false) => {
      const el = scroller.current;
      if (!el || !sizes) return;
      const p = Math.min(Math.max(1, page), sizes.length);
      // Mirror of the scroll handler: offset is measured 56px below the viewport top (under the toolbar).
      const top = tops[p - 1] + offset * sizes[p - 1].h * scale - 56;
      el.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
    },
    [sizes, tops, scale],
  );

  // Restore the last reading position once the layout is known. After a zoom
  // gesture, keep the point under the fingers/cursor where it was; after other
  // zoom changes (buttons), keep the same page position.
  useLayoutEffect(() => {
    if (!sizes || !width) return;
    const el = scroller.current;
    const a = anchor.current;
    anchor.current = null;
    if (el && a) {
      el.scrollLeft = (a.sx + a.fx) * a.r - a.fx;
      el.scrollTop = (a.sy + a.fy - PAD_TOP) * a.r + PAD_TOP - a.fy;
    } else scrollToPos(position.current.page, position.current.offset);
    restored.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizes, width > 0, scale]);

  // Track the current page as the reader scrolls.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !sizes) return;
    let raf = 0;
    let lastY = el.scrollTop;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const y = el.scrollTop;
        if (Math.abs(y - lastY) > 12) {
          onScrollDir(y > lastY ? "down" : "up");
          lastY = y;
        }
        if (!restored.current) return;
        const probe = y + el.clientHeight * 0.25;
        let i = 0;
        while (i < sizes.length - 1 && tops[i + 1] <= probe) i++;
        const h = sizes[i].h * scale;
        let offset = Math.min(1, Math.max(0, (y + 56 - tops[i]) / h));
        if (y + el.clientHeight >= el.scrollHeight - 4) {
          i = sizes.length - 1;
          offset = 1;
        }
        position.current = { page: i + 1, offset };
        onPosition(i + 1, offset);
        // Render the pages around what's on screen.
        const first = Math.max(0, i - 1);
        let last = i;
        while (last < sizes.length - 1 && tops[last + 1] < y + el.clientHeight * 1.8) last++;
        const next = new Set<number>();
        for (let k = first; k <= Math.min(sizes.length - 1, last + 1); k++) next.add(k + 1);
        setVisible((prev) => (prev.size === next.size && [...next].every((n) => prev.has(n)) ? prev : next));
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [sizes, tops, scale, onPosition, onScrollDir]);

  useImperativeHandle(
    ref,
    () => ({
      goToPage: (page, offset = 0, smooth = false) => {
        position.current = { page, offset };
        scrollToPos(page, offset, smooth);
      },
      flashHighlight: (id) => {
        const h = highlights.find((x) => x.id === id);
        if (!h || !sizes) return;
        const r = h.rects[0];
        position.current = { page: h.page_number, offset: r ? Math.max(0, r.y - 0.15) : 0 };
        scrollToPos(h.page_number, position.current.offset, false);
        setFlashId(id);
        setTimeout(() => setFlashId(null), 3200);
      },
      showSearchHit: (page, query) => {
        position.current = { page, offset: 0 };
        scrollToPos(page, 0);
        setSearchHit({ page, query, nonce: Date.now() });
      },
    }),
    [highlights, scrollToPos, sizes],
  );

  // Text selection → highlight toolbar.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const sel = document.getSelection();
        if (!sel || sel.isCollapsed || !sel.rangeCount) return onSelection(null);
        const anchorEl = (sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement) ?? null;
        const pageEl = anchorEl?.closest<HTMLElement>("[data-page]");
        if (!pageEl || !inner.current?.contains(pageEl)) return onSelection(null);
        const text = sel.toString().replace(/\s+/g, " ").trim();
        if (text.length < 2) return onSelection(null);
        const range = sel.getRangeAt(0);
        const rects = clientRectsToNorm(pageEl, [...range.getClientRects()]);
        const b = range.getBoundingClientRect();
        onSelection({
          page: Number(pageEl.dataset.page),
          text,
          rects,
          anchor: { top: b.top, bottom: b.bottom, left: b.left, right: b.right },
        });
      }, 220);
    };
    document.addEventListener("selectionchange", check);
    return () => {
      clearTimeout(t);
      document.removeEventListener("selectionchange", check);
    };
  }, [onSelection]);

  // Zoom gestures: pinch and double-tap (touch), Ctrl/⌘ + wheel (desktop).
  // Handlers sit on the scroller (present from the first render) and look up the
  // page content lazily, so they work as soon as the PDF has been laid out.
  const hasLayout = !!sizes;
  useEffect(() => {
    const el = scroller.current;
    if (!el || !hasLayout) return;
    let startDist = 0;
    let ratio = 1;
    let focal = { x: 0, y: 0 };
    let lastTap = { t: 0, x: 0, y: 0 };
    let tapStart: { x: number; y: number; t: number } | null = null;

    // Zoom to `next`, keeping the point (fx, fy) — relative to the scroller — still.
    const zoomAt = (next: number, fx: number, fy: number) => {
      const target = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)) * 100) / 100;
      if (Math.abs(target - zoom) < 0.01) return;
      anchor.current = { fx, fy, sx: el.scrollLeft, sy: el.scrollTop, r: target / zoom };
      onZoom(target);
    };
    const local = (x: number, y: number) => {
      const b = el.getBoundingClientRect();
      return { x: x - b.left, y: y - b.top };
    };
    const dist = (e: TouchEvent) =>
      Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);

    const onStart = (e: TouchEvent) => {
      const content = inner.current;
      if (e.touches.length === 2 && content) {
        tapStart = null;
        startDist = dist(e);
        ratio = 1;
        focal = local(
          (e.touches[0].clientX + e.touches[1].clientX) / 2,
          (e.touches[0].clientY + e.touches[1].clientY) / 2,
        );
        // transform-origin in content coordinates
        content.style.transformOrigin = `${focal.x + el.scrollLeft}px ${focal.y + el.scrollTop}px`;
      } else if (e.touches.length === 1) {
        tapStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
      }
    };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && startDist && inner.current) {
        e.preventDefault();
        ratio = Math.min(ZOOM_MAX / zoom, Math.max(ZOOM_MIN / zoom, dist(e) / startDist));
        inner.current.style.transform = `scale(${ratio})`;
      } else if (tapStart && e.touches.length === 1) {
        const t = e.touches[0];
        if (Math.hypot(t.clientX - tapStart.x, t.clientY - tapStart.y) > 10) tapStart = null;
      }
    };
    const onEnd = (e: TouchEvent) => {
      if (startDist) {
        if (e.touches.length > 0) return; // wait until both fingers lift
        startDist = 0;
        if (inner.current) inner.current.style.transform = "";
        if (Math.abs(ratio - 1) > 0.04) zoomAt(zoom * ratio, focal.x, focal.y);
        return;
      }
      // Double-tap: zoom in to 2× at that point, or back to fit width.
      if (!tapStart || Date.now() - tapStart.t > 300) return;
      if ((e.target as HTMLElement)?.closest?.("[data-ink=active]")) return; // writing, not zooming
      const now = Date.now();
      const { x, y } = tapStart;
      tapStart = null;
      if ((e.target as HTMLElement)?.closest?.(".hl-rect")) return;
      if (now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) {
        lastTap = { t: 0, x: 0, y: 0 };
        if (!document.getSelection()?.isCollapsed) return;
        e.preventDefault();
        const p = local(x, y);
        zoomAt(zoom > 1.2 ? 1 : 2, p.x, p.y);
      } else lastTap = { t: now, x, y };
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const p = local(e.clientX, e.clientY);
      zoomAt(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), p.x, p.y);
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd, { passive: false });
    el.addEventListener("touchcancel", onEnd);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
      el.removeEventListener("wheel", onWheel);
    };
  }, [zoom, onZoom, hasLayout]);

  const byPage = useMemo(() => {
    const m = new Map<number, Highlight[]>();
    for (const h of highlights) m.set(h.page_number, [...(m.get(h.page_number) ?? []), h]);
    return m;
  }, [highlights]);

  return (
    <div
      ref={scroller}
      className="h-full overflow-auto overscroll-contain"
      style={{ touchAction: "pan-x pan-y" }}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest(".hl-rect")) return;
        if (document.getSelection()?.isCollapsed) onTap();
      }}
    >
      {sizes && renderOverlay?.(geo, scroller)}
      {!sizes ? null : (
        <div
          ref={inner}
          style={{
            height: totalHeight,
            position: "relative",
            minWidth: "100%",
            ...(notebook
              ? {
                  width: sheetWidth,
                  ["--nb-left" as string]: `${NB_LEFT}px`,
                  ["--nb-line" as string]: `${Math.max(10, NB_LINE_PT * scale)}px`,
                }
              : {}),
          }}
          className={cn("will-change-transform", notebook && "nb-sheet")}
        >
          {sizes.map((s, i) => {
            const n = i + 1;
            const w = s.w * scale;
            return (
              <div
                key={n}
                style={{ position: "absolute", top: tops[i], left: 0, right: 0, width: notebook ? sheetWidth : Math.max(w + 24, width) }}
              >
                <PageView
                  doc={doc}
                  pageNumber={n}
                  scale={scale}
                  width={w}
                  height={s.h * scale}
                  active={visible.has(n)}
                  highlights={byPage.get(n)}
                  aiHighlightIds={aiHighlightIds}
                  flashId={flashId}
                  searchQuery={searchHit?.page === n ? searchHit.query : null}
                  searchNonce={searchHit?.page === n ? searchHit.nonce : 0}
                  onHighlightTap={onHighlightTap}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});

const PageView = memo(function PageView({
  doc,
  pageNumber,
  scale,
  width,
  height,
  active,
  highlights,
  aiHighlightIds,
  flashId,
  searchQuery,
  searchNonce,
  onHighlightTap,
}: {
  doc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  width: number;
  height: number;
  active: boolean;
  highlights?: Highlight[];
  aiHighlightIds?: Set<string>;
  flashId: string | null;
  searchQuery: string | null;
  searchNonce: number;
  onHighlightTap: (id: string) => void;
}) {
  const pageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState(0); // bumps when the text layer is ready
  const [located, setLocated] = useState<Record<string, NormRect[]>>({});
  const [hitRects, setHitRects] = useState<NormRect[]>([]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null = null;
    let textLayer: { cancel: () => void } | null = null;
    const canvas = canvasRef.current!;
    const textDiv = textRef.current!;
    void (async () => {
      try {
        const [pdfjs, page] = await Promise.all([loadPdfjs(), doc.getPage(pageNumber)]);
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const os = Math.min(dpr, Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height)));
        const off = document.createElement("canvas");
        off.width = Math.floor(viewport.width * os);
        off.height = Math.floor(viewport.height * os);
        renderTask = page.render({
          canvas: off,
          viewport,
          transform: os !== 1 ? [os, 0, 0, os, 0, 0] : undefined,
        });
        await renderTask.promise;
        if (cancelled) return;
        // Swap in the finished bitmap (no blank flash while re-rendering on zoom).
        canvas.width = off.width;
        canvas.height = off.height;
        canvas.getContext("2d")!.drawImage(off, 0, 0);
        off.width = 0;

        textDiv.replaceChildren();
        const tl = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: textDiv, viewport });
        textLayer = tl;
        await tl.render();
        if (cancelled) return;
        const end = document.createElement("div");
        end.className = "endOfContent";
        textDiv.append(end);
        setRendered((r) => r + 1);
      } catch (e) {
        if ((e as Error)?.name !== "RenderingCancelledException") console.warn("render failed", pageNumber, e);
      }
    })();
    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [active, doc, pageNumber, scale]);

  // Free memory when the page scrolls far away.
  useEffect(() => {
    if (active) return;
    const c = canvasRef.current;
    if (c) {
      c.width = 0;
      c.height = 0;
    }
    textRef.current?.replaceChildren();
  }, [active]);

  // Highlights made in text mode have no rectangles yet: find them in the text layer.
  useEffect(() => {
    if (!rendered || !highlights?.length || !pageRef.current || !textRef.current) return;
    const missing = highlights.filter((h) => !h.rects.length && !located[h.id]);
    if (!missing.length) return;
    const found: Record<string, NormRect[]> = {};
    for (const h of missing) found[h.id] = findTextRects(pageRef.current, textRef.current, h.selected_text) ?? [];
    setLocated((l) => ({ ...l, ...found }));
  }, [rendered, highlights, located]);

  useEffect(() => {
    if (!rendered || !searchQuery || !pageRef.current || !textRef.current) {
      setHitRects([]);
      return;
    }
    setHitRects(findTextRects(pageRef.current, textRef.current, searchQuery) ?? []);
    const t = setTimeout(() => setHitRects([]), 4000);
    return () => clearTimeout(t);
  }, [rendered, searchQuery, searchNonce]);

  return (
    <div
      ref={pageRef}
      data-page={pageNumber}
      className="pdf-page"
      style={{ width, height, ["--total-scale-factor" as string]: scale, ["--scale-factor" as string]: scale }}
    >
      <canvas ref={canvasRef} aria-hidden />
      <div ref={textRef} className="textLayer" />
      <div className="hl-layer" style={{ zIndex: 4 }}>
        {highlights?.map((h) =>
          (h.rects.length ? h.rects : located[h.id] ?? []).map((r, i) => (
            <div
              key={`${h.id}-${i}`}
              role="button"
              aria-label={aiHighlightIds?.has(h.id) ? "Passage with AI answer" : "Highlight"}
              onClick={(e) => {
                e.stopPropagation();
                onHighlightTap(h.id);
              }}
              className={cn("hl-rect", `hl-${h.color}`, flashId === h.id && "hl-flash", i === 0 && h.annotation && "hl-has-note", i === 0 && aiHighlightIds?.has(h.id) && "hl-has-ai")}
              style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
            />
          )),
        )}
        {hitRects.map((r, i) => (
          <div
            key={`hit-${i}`}
            className="hl-rect hl-search"
            style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, pointerEvents: "none" }}
          />
        ))}
      </div>
      {!active && (
        <div className="absolute inset-0 grid place-items-center text-sm text-neutral-400 select-none">{pageNumber}</div>
      )}
    </div>
  );
});
