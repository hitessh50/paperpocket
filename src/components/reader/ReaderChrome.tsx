"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Copy, MessageSquarePlus, Search, Sparkles } from "lucide-react";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { searchPages } from "@/lib/pdf/textmatch";
import { routes } from "@/lib/nav";
import { HIGHLIGHT_COLORS, type Bookmark, type Highlight, type HighlightColor, type Note } from "@/lib/types";
import { HighlightItem, NoteItem } from "@/components/notes/AnnotationItems";
import { NotebookEditor } from "@/components/notes/NotebookEditor";
import { hlSwatch } from "@/components/notes/HighlightSheet";
import { Input } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { Spinner } from "@/components/ui/misc";
import { cn } from "@/components/ui/cn";
import type { SelectionInfo } from "./PdfView";

/* ------------------------------------------------------------------ */
/* Floating toolbar for a text selection                                */
/* ------------------------------------------------------------------ */

export function SelectionBar({
  sel,
  onHighlight,
  onNote,
  onCopy,
  onAsk,
}: {
  sel: SelectionInfo;
  onHighlight: (c: HighlightColor) => void;
  onNote: () => void;
  onCopy: () => void;
  onAsk: () => void;
}) {
  const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const vw = typeof window !== "undefined" ? window.innerWidth : 400;
  // On touch screens the OS menu sits above the selection, so we go below.
  let top = coarse ? sel.anchor.bottom + 14 : sel.anchor.top - 58;
  if (top < 60) top = sel.anchor.bottom + 14;
  if (top > vh - 130) top = Math.max(60, sel.anchor.top - 58);
  const center = Math.min(vw - 170, Math.max(170, (sel.anchor.left + sel.anchor.right) / 2));
  return (
    <div
      className="animate-fade fixed z-40 flex -translate-x-1/2 items-center gap-1 rounded-full border border-line bg-surface p-1.5 shadow-pop"
      style={{ top, left: center }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {HIGHLIGHT_COLORS.map((c) => (
        <button
          key={c}
          aria-label={`Highlight ${c}`}
          onClick={() => onHighlight(c)}
          className={cn("h-8 w-8 rounded-full border border-black/10 transition-transform active:scale-90", hlSwatch[c])}
        />
      ))}
      <span className="mx-1 h-6 w-px bg-line" />
      <button onClick={onNote} className="flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink hover:bg-surface-2">
        <MessageSquarePlus size={15} /> Note
      </button>
      <button onClick={onAsk} aria-label="Ask AI about this passage" className="grid h-8 w-8 place-items-center rounded-full text-accent hover:bg-surface-2">
        <Sparkles size={15} />
      </button>
      <button onClick={onCopy} aria-label="Copy" className="grid h-8 w-8 place-items-center rounded-full text-ink-2 hover:bg-surface-2">
        <Copy size={15} />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* In-paper search                                                      */
/* ------------------------------------------------------------------ */

export function SearchSheet({
  open,
  onClose,
  pages,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  pages: string[] | null;
  onPick: (page: number, query: string) => void;
}) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 200);
    return () => clearTimeout(t);
  }, [q]);
  const hits = useMemo(() => (pages && debounced.trim().length >= 2 ? searchPages(pages, debounced) : []), [pages, debounced]);
  return (
    <Sheet open={open} onClose={onClose} title="Search in paper" size="lg">
      <div className="relative">
        <Search size={17} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" />
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a word or phrase" className="pl-10" />
      </div>
      {!pages ? (
        <p className="mt-6 flex items-center gap-2 text-sm text-ink-3">
          <Spinner size={14} /> Preparing the text…
        </p>
      ) : debounced.trim().length >= 2 ? (
        <>
          <p className="mt-4 text-[12px] text-ink-3">
            {hits.length === 0 ? "No matches" : `${hits.length}${hits.length >= 200 ? "+" : ""} matches`}
          </p>
          <ul className="mt-2 divide-y divide-line">
            {hits.map((h) => (
              <li key={h.index}>
                <button onClick={() => onPick(h.page, debounced)} className="block w-full py-3 text-left">
                  <span className="text-[12px] font-medium text-accent">Page {h.page}</span>
                  <p className="mt-0.5 text-[14px] leading-relaxed text-ink-2">
                    {h.snippet.slice(0, h.start)}
                    <mark className="rounded bg-accent-soft px-0.5 text-ink">{h.snippet.slice(h.start, h.end)}</mark>
                    {h.snippet.slice(h.end)}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* Go to page                                                           */
/* ------------------------------------------------------------------ */

interface JumpProps {
  open: boolean;
  onClose: () => void;
  page: number;
  total: number;
  onGo: (p: number) => void;
}

export function PageJumpSheet(props: JumpProps) {
  return props.open ? <PageJumpBody {...props} /> : null;
}

function PageJumpBody({ onClose, page, total, onGo }: JumpProps) {
  const [v, setV] = useState(page);
  return (
    <Sheet open onClose={onClose} title="Go to page" size="sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onGo(Math.min(total, Math.max(1, v)));
        }}
      >
        <input
          type="range"
          min={1}
          max={total}
          value={v}
          onChange={(e) => setV(Number(e.target.value))}
          className="w-full accent-[var(--accent)]"
          aria-label="Page"
        />
        <div className="mt-4 flex items-center gap-3">
          <Input
            type="number"
            min={1}
            max={total}
            value={v}
            onChange={(e) => setV(Number(e.target.value))}
            className="w-24 text-center"
            inputMode="numeric"
          />
          <span className="text-sm text-ink-3">of {total}</span>
          <button type="submit" className="ml-auto h-10 rounded-xl bg-accent px-5 text-sm font-medium text-accent-ink">
            Go
          </button>
        </div>
      </form>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* Side panel: contents, highlights, notes, bookmarks, notebook         */
/* ------------------------------------------------------------------ */

interface OutlineItem {
  title: string;
  page: number | null;
  depth: number;
}

async function loadOutline(doc: PDFDocumentProxy): Promise<OutlineItem[]> {
  const outline = await doc.getOutline().catch(() => null);
  if (!outline) return [];
  const out: OutlineItem[] = [];
  const walk = async (items: typeof outline, depth: number) => {
    for (const it of items) {
      let page: number | null = null;
      try {
        const dest = typeof it.dest === "string" ? await doc.getDestination(it.dest) : it.dest;
        if (Array.isArray(dest) && dest[0]) {
          page = typeof dest[0] === "number" ? dest[0] + 1 : (await doc.getPageIndex(dest[0])) + 1;
        }
      } catch {
        /* unresolved destination */
      }
      out.push({ title: it.title, page, depth });
      if (depth < 2 && it.items?.length) await walk(it.items, depth + 1);
    }
  };
  await walk(outline, 0);
  return out;
}

export type PanelTab = "contents" | "highlights" | "notes" | "bookmarks" | "notebook";

export function ReaderPanel({
  open,
  onClose,
  tab,
  setTab,
  doc,
  paperId,
  highlights,
  notes,
  bookmarks,
  onGoPage,
  onOpenHighlight,
  onOpenNote,
}: {
  open: boolean;
  onClose: () => void;
  tab: PanelTab;
  setTab: (t: PanelTab) => void;
  doc: PDFDocumentProxy | null;
  paperId: string;
  highlights: Highlight[];
  notes: Note[];
  bookmarks: Bookmark[];
  onGoPage: (p: number) => void;
  onOpenHighlight: (id: string) => void;
  onOpenNote: (n: Note) => void;
}) {
  const [outline, setOutline] = useState<OutlineItem[] | null>(null);
  useEffect(() => {
    if (open && doc && outline === null) void loadOutline(doc).then(setOutline);
  }, [open, doc, outline]);
  const shortNotes = notes.filter((n) => n.note_type !== "paper");
  const tabs: { id: PanelTab; label: string; count?: number }[] = [
    { id: "notebook", label: "Notebook" },
    { id: "highlights", label: "Highlights", count: highlights.length },
    { id: "notes", label: "Notes", count: shortNotes.length },
    { id: "bookmarks", label: "Bookmarks", count: bookmarks.length },
    { id: "contents", label: "Contents" },
  ];
  return (
    <Sheet open={open} onClose={onClose} size="full" title="">
      <div className="no-scrollbar -mx-5 flex gap-4 overflow-x-auto border-b border-line px-5">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "-mb-px shrink-0 border-b-2 pb-2.5 text-[14px]",
              tab === t.id ? "border-accent font-medium text-ink" : "border-transparent text-ink-3",
            )}
          >
            {t.label}
            {!!t.count && <span className="ml-1 text-[12px] text-ink-3">{t.count}</span>}
          </button>
        ))}
      </div>
      <div className="pt-4">
        {tab === "notebook" && <NotebookEditor paperId={paperId} compact />}
        {tab === "highlights" &&
          (highlights.length ? (
            <div className="space-y-3">
              {highlights.map((h) => (
                <HighlightItem key={h.id} h={h} onOpen={() => onOpenHighlight(h.id)} />
              ))}
            </div>
          ) : (
            <Empty>Select any passage to highlight it or attach a thought.</Empty>
          ))}
        {tab === "notes" &&
          (shortNotes.length ? (
            <div className="space-y-3">
              {shortNotes.map((n) => (
                <NoteItem key={n.id} n={n} onOpen={() => onOpenNote(n)} />
              ))}
            </div>
          ) : (
            <Empty>Tap the pen button while reading to jot down a thought.</Empty>
          ))}
        {tab === "bookmarks" &&
          (bookmarks.length ? (
            <ul className="divide-y divide-line">
              {bookmarks.map((b) => (
                <li key={b.id}>
                  <button onClick={() => onGoPage(b.page_number)} className="w-full py-3 text-left text-[15px] hover:text-accent">
                    Page {b.page_number}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Use the bookmark button to mark pages to come back to.</Empty>
          ))}
        {tab === "contents" &&
          (outline === null ? (
            <Spinner />
          ) : outline.length ? (
            <ul>
              {outline.map((o, i) => (
                <li key={i}>
                  <button
                    disabled={!o.page}
                    onClick={() => o.page && onGoPage(o.page)}
                    className="flex w-full items-baseline gap-3 py-2 text-left hover:text-accent disabled:opacity-50"
                    style={{ paddingLeft: o.depth * 16 }}
                  >
                    <span className={cn("flex-1", o.depth === 0 ? "text-[15px] font-medium" : "text-[14px] text-ink-2")}>{o.title}</span>
                    {o.page && <span className="text-[12px] text-ink-3">{o.page}</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>This PDF doesn&apos;t include a table of contents.</Empty>
          ))}
      </div>
      <div className="mt-6 text-center">
        <Link href={routes.paper(paperId)} className="text-[13px] text-ink-3 hover:text-ink">
          Paper details
        </Link>
      </div>
    </Sheet>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-10 text-center text-sm text-ink-3">{children}</p>;
}
