"use client";
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { findRanges } from "@/lib/pdf/textmatch";
import type { Highlight } from "@/lib/types";
import type { SelectionInfo, ViewerHandle } from "./PdfView";
import { cn } from "@/components/ui/cn";

interface Props {
  pages: string[];
  highlights: Highlight[];
  aiHighlightIds?: Set<string>;
  textSize: number;
  initialPage: number;
  initialOffset: number;
  onPosition: (page: number, offset: number) => void;
  onSelection: (s: SelectionInfo | null) => void;
  onHighlightTap: (id: string) => void;
  onTap: () => void;
  onScrollDir: (dir: "up" | "down") => void;
}

type Seg = { text: string; hl?: Highlight; search?: boolean };

/** Split paragraphs into plain / highlighted segments for one page. */
function segmentPage(paras: string[], hls: Highlight[], query: string | null): Seg[][] {
  const joined = paras.join("\n\n");
  const marks: { s: number; e: number; hl?: Highlight; search?: boolean }[] = [];
  for (const h of hls) {
    const r = findRanges(joined, h.selected_text)[0];
    if (r) marks.push({ s: r[0], e: r[1], hl: h });
  }
  if (query) for (const [s, e] of findRanges(joined, query)) marks.push({ s, e, search: true });
  marks.sort((a, b) => a.s - b.s);
  const out: Seg[][] = [];
  let base = 0;
  for (const p of paras) {
    const segs: Seg[] = [];
    let cur = 0;
    for (const m of marks) {
      const s = Math.max(m.s - base, cur);
      const e = Math.min(m.e - base, p.length);
      if (e <= s || s >= p.length) continue;
      if (s > cur) segs.push({ text: p.slice(cur, s) });
      segs.push({ text: p.slice(s, e), hl: m.hl, search: m.search });
      cur = e;
    }
    if (cur < p.length) segs.push({ text: p.slice(cur) });
    out.push(segs);
    base += p.length + 2;
  }
  return out;
}

const markClass: Record<string, string> = {
  yellow: "bg-[var(--hl-yellow)]",
  green: "bg-[var(--hl-green)]",
  blue: "bg-[var(--hl-blue)]",
  pink: "bg-[var(--hl-pink)]",
};

/**
 * Reflowed reading mode: the paper's extracted text set as a comfortable
 * single column. Page markers keep references aligned with the PDF.
 */
export const ReflowView = forwardRef<ViewerHandle, Props>(function ReflowView(
  { pages, highlights, aiHighlightIds, textSize, initialPage, initialOffset, onPosition, onSelection, onHighlightTap, onTap, onScrollDir },
  ref,
) {
  const scroller = useRef<HTMLDivElement>(null);
  const sections = useRef<(HTMLElement | null)[]>([]);
  const position = useRef({ page: initialPage, offset: initialOffset });
  const ready = useRef(false);
  const [search, setSearch] = useState<{ page: number; query: string } | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);

  const paged = useMemo(() => {
    const byPage = new Map<number, Highlight[]>();
    highlights.forEach((h) => byPage.set(h.page_number, [...(byPage.get(h.page_number) ?? []), h]));
    return pages.map((text, i) =>
      segmentPage(
        text.split(/\n{2,}/).filter((p) => p.trim()),
        byPage.get(i + 1) ?? [],
        search?.page === i + 1 ? search.query : null,
      ),
    );
  }, [pages, highlights, search]);

  const scrollTo = (page: number, offset: number, smooth = false) => {
    const el = scroller.current;
    const sec = sections.current[page - 1];
    if (!el || !sec) return;
    el.scrollTo({ top: sec.offsetTop + offset * sec.offsetHeight - 70, behavior: smooth ? "smooth" : "auto" });
  };

  useLayoutEffect(() => {
    scrollTo(position.current.page, position.current.offset);
    ready.current = true;
  }, [textSize]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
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
        if (!ready.current) return;
        const probe = y + 70;
        let i = 0;
        while (i < sections.current.length - 1 && (sections.current[i + 1]?.offsetTop ?? Infinity) <= probe) i++;
        const sec = sections.current[i];
        if (!sec) return;
        let offset = Math.min(1, Math.max(0, (probe - sec.offsetTop) / sec.offsetHeight));
        let page = i + 1;
        if (y + el.clientHeight >= el.scrollHeight - 4) {
          page = sections.current.length;
          offset = 1;
        }
        position.current = { page, offset };
        onPosition(page, offset);
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [onPosition, onScrollDir]);

  useImperativeHandle(ref, () => ({
    goToPage: (page, offset = 0, smooth = false) => {
      position.current = { page, offset };
      scrollTo(page, offset, smooth);
    },
    flashHighlight: (id) => {
      const h = highlights.find((x) => x.id === id);
      if (!h) return;
      scrollTo(h.page_number, 0);
      setFlashId(id);
      setTimeout(() => {
        document.querySelector(`[data-hl="${id}"]`)?.scrollIntoView({ block: "center" });
      }, 50);
      setTimeout(() => setFlashId(null), 3200);
    },
    showSearchHit: (page, query) => {
      setSearch({ page, query });
      setTimeout(() => document.querySelector("[data-search-hit]")?.scrollIntoView({ block: "center" }), 60);
    },
  }));

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const sel = document.getSelection();
        if (!sel || sel.isCollapsed || !sel.rangeCount) return onSelection(null);
        const node = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement;
        const sec = node?.closest<HTMLElement>("[data-rpage]");
        if (!sec || !scroller.current?.contains(sec)) return onSelection(null);
        const text = sel.toString().replace(/\s+/g, " ").trim();
        if (text.length < 2) return onSelection(null);
        const b = sel.getRangeAt(0).getBoundingClientRect();
        onSelection({
          page: Number(sec.dataset.rpage),
          text,
          rects: [],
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

  return (
    <div
      ref={scroller}
      className="h-full overflow-y-auto"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("mark")) return;
        if (document.getSelection()?.isCollapsed) onTap();
      }}
    >
      <article className="reflow mx-auto max-w-[38rem] px-6 pt-20 pb-40" style={{ fontSize: textSize }}>
        {paged.map((paras, i) => (
          <section key={i} data-rpage={i + 1} ref={(el) => void (sections.current[i] = el)} className="pb-6">
            <div className="my-6 flex items-center gap-3 font-sans text-[11px] tracking-[0.12em] text-ink-3 uppercase select-none">
              <span className="h-px flex-1 bg-line" /> Page {i + 1} <span className="h-px flex-1 bg-line" />
            </div>
            {paras.length === 0 ? (
              <p className="font-sans text-sm text-ink-3 italic">No text on this page (it may be a figure or a scan).</p>
            ) : (
              paras.map((segs, j) => (
                <p key={j}>
                  {segs.map((s, k) =>
                    s.hl ? (
                      <mark
                        key={k}
                        data-hl={s.hl.id}
                        onClick={() => onHighlightTap(s.hl!.id)}
                        className={cn(markClass[s.hl.color], flashId === s.hl.id && "hl-flash", s.hl.annotation && "underline decoration-accent/60 decoration-dotted underline-offset-4")}
                      >
                        {aiHighlightIds?.has(s.hl.id) && (
                          <sup className="mr-0.5 font-sans text-[0.7em] text-accent" aria-label="Has AI answer">
                            ✦
                          </sup>
                        )}
                        {s.text}
                      </mark>
                    ) : s.search ? (
                      <mark key={k} data-search-hit className="hl-search">
                        {s.text}
                      </mark>
                    ) : (
                      <span key={k}>{s.text}</span>
                    ),
                  )}
                </p>
              ))
            )}
          </section>
        ))}
      </article>
    </div>
  );
});
