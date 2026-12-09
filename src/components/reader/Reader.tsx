"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bookmark as BookmarkIcon,
  CaseSensitive,
  FileText,
  ListTree,
  Minus,
  NotebookPen,
  PenLine,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";
import { toggleBookmark } from "@/lib/data/bookmarks";
import { getPdfBlob } from "@/lib/data/files";
import { createHighlight } from "@/lib/data/highlights";
import { useBookmarks, useHighlights, useNotesForPaper, usePaper } from "@/lib/data/hooks";
import { markOpened, saveProgress, setStatus } from "@/lib/data/papers";
import { startReadingTimer } from "@/lib/activity/track";
import { routes } from "@/lib/nav";
import { ensurePaperText } from "@/lib/pdf/indexer";
import { closePdf, openPdf, type PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import type { HighlightColor, Note, NormRect } from "@/lib/types";
import { HighlightSheet } from "@/components/notes/HighlightSheet";
import { AskAiSheet } from "@/components/ai/AskAiSheet";
import { NoteSheet } from "@/components/notes/NoteSheet";
import { IconButton } from "@/components/ui/Button";
import { EmptyState, Spinner } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/Sheet";
import { toast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";
import { PdfView, ZOOM_MAX, ZOOM_MIN, type SelectionInfo, type ViewerHandle } from "./PdfView";
import { PageJumpSheet, ReaderPanel, SearchSheet, SelectionBar, type PanelTab } from "./ReaderChrome";
import { ReflowView } from "./ReflowView";
import { InkOverlay, type InkSelection } from "./ink/InkOverlay";
import { InkToolbar } from "./ink/InkToolbar";
import { useInk, useInkTools } from "./ink/useInk";
import { useReaderPrefs, type ReaderTheme } from "./prefs";

export function Reader({ id, startPage, highlightId }: { id: string; startPage: number | null; highlightId: string | null }) {
  const router = useRouter();
  const paper = usePaper(id);
  const highlights = useHighlights(id) ?? [];
  const notes = useNotesForPaper(id) ?? [];
  const bookmarks = useBookmarks(id) ?? [];
  const [prefs, setPrefs] = useReaderPrefs();
  const notesKey = notes.map((n) => `${n.id}:${n.highlight_id ?? ""}:${n.note_type}`).join(",");
  const aiHighlightIds = useMemo(
    () => new Set(notes.filter((n) => n.note_type === "ai" && n.highlight_id).map((n) => n.highlight_id!)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notesKey],
  );

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pages, setPages] = useState<string[] | null>(null);
  const [textFailed, setTextFailed] = useState(false);
  const [page, setPage] = useState(1);
  const [offset, setOffset] = useState(0);
  const [chrome, setChrome] = useState(true);
  const [selection, setSelection] = useState<SelectionInfo | null>(null);
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [notebook, setNotebook] = useState(false);
  const [inkSel, setInkSel] = useState<InkSelection | null>(null);
  const ink = useInk(id);
  const inkTools = useInkTools();
  const [quickNote, setQuickNote] = useState<{ note: Note | null } | null>(null);
  const [hlOpen, setHlOpen] = useState<{ id: string; focus: boolean } | null>(null);
  const [ask, setAsk] = useState<{
    passage: string | null;
    page: number;
    rects?: NormRect[];
    highlightId?: string;
  } | null>(null);

  const viewer = useRef<ViewerHandle>(null);
  const blobRef = useRef<Blob | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ page: 1, offset: 0, total: 0 });
  const jumped = useRef(false);

  // Where to start: an explicit ?page, otherwise exactly where you left off.
  // (Set once while rendering, the React-sanctioned way to derive initial state.)
  const [start, setStart] = useState<{ page: number; offset: number } | null>(null);
  if (paper && !start) {
    setStart(
      startPage
        ? { page: startPage, offset: 0 }
        : { page: paper.last_read_page || 1, offset: paper.last_read_offset || 0 },
    );
  }

  const paperLoaded = !!paper;
  const hasPdf = !!paper?.pdf_storage_path;
  useEffect(() => {
    if (!paperLoaded || !hasPdf) return;
    let cancelled = false;
    let opened: PDFDocumentProxy | null = null;
    void markOpened(id);
    void (async () => {
      try {
        const p = paper!;
        const blob = await getPdfBlob(p);
        blobRef.current = blob;
        opened = await openPdf(blob);
        if (cancelled) return void closePdf(opened);
        latest.current.total = opened.numPages;
        setDoc(opened);
      } catch (e) {
        if (!cancelled) setLoadError((e as Error).message || "Couldn't open this PDF.");
      }
    })();
    return () => {
      cancelled = true;
      if (opened) void closePdf(opened);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, paperLoaded, hasPdf]);

  // Extract text in the background (search + reflow mode).
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    const t = setTimeout(() => {
      void ensurePaperText(id, blobRef.current ?? undefined).then((p) => {
        if (cancelled) return;
        if (p) setPages(p);
        else setTextFailed(true);
      });
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [doc, id]);

  // Jump to a highlight from the notes library.
  useEffect(() => {
    if (!doc || !highlightId || jumped.current || !highlights.length) return;
    if (prefs.mode === "text" && !pages) return;
    jumped.current = true;
    setTimeout(() => viewer.current?.flashHighlight(highlightId), 350);
  }, [doc, highlightId, highlights.length, prefs.mode, pages]);

  const flushProgress = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const { page, offset, total } = latest.current;
    if (total) void saveProgress(id, page, offset, total);
  }, [id]);

  const onPosition = useCallback(
    (p: number, o: number) => {
      latest.current = { ...latest.current, page: p, offset: o };
      setPage(p);
      setOffset(o);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(flushProgress, 900);
    },
    [flushProgress],
  );

  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && flushProgress();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flushProgress);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flushProgress);
      flushProgress();
    };
  }, [flushProgress]);

  // Count active reading time for the "Your reading" calendar.
  useEffect(() => {
    if (!doc) return;
    return startReadingTimer(id);
  }, [doc, id]);

  const onScrollDir = useCallback((d: "up" | "down") => setChrome(d === "up"), []);
  const onTap = useCallback(() => setChrome((c) => !c), []);
  const onSelection = useCallback((s: SelectionInfo | null) => setSelection(s), []);
  const onHighlightTap = useCallback((hid: string) => setHlOpen({ id: hid, focus: false }), []);
  const onZoom = useCallback((z: number) => setPrefs({ zoom: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) }), [setPrefs]);

  const deleteInkSelection = useCallback(() => {
    if (!inkSel) return;
    const changes = new Map([...inkSel].map(([p, ids]) => [p, (ink.pages.get(p) ?? []).filter((s) => !ids.has(s.id))]));
    ink.commit(changes);
    setInkSel(null);
  }, [inkSel, ink]);

  // Notebook mode keyboard: undo/redo, delete the lassoed ink.
  useEffect(() => {
    if (!notebook) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input, textarea, [contenteditable=true]")) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "z" && !e.shiftKey) ink.undo();
      else if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) ink.redo();
      else if ((k === "delete" || k === "backspace") && inkSel) deleteInkSelection();
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [notebook, ink, inkSel, deleteInkSelection]);

  function openNotebook() {
    if (prefs.mode === "text") {
      setStart({ page, offset: 0 });
      setPrefs({ mode: "pdf" });
    }
    if (inkTools.mode === "select") inkTools.setMode("pen");
    setChrome(true);
    setNotebook(true);
  }

  async function highlight(color: HighlightColor, thenNote = false) {
    if (!selection) return;
    const h = await createHighlight({
      paper_id: id,
      page_number: selection.page,
      selected_text: selection.text,
      rects: selection.rects,
      color,
    });
    document.getSelection()?.removeAllRanges();
    setSelection(null);
    if (thenNote) setHlOpen({ id: h.id, focus: true });
    else toast("Highlighted");
  }

  function goToPage(p: number) {
    viewer.current?.goToPage(p, 0);
    setJumpOpen(false);
    setPanel(null);
  }

  if (paper === undefined) return <FullCenter><Spinner /></FullCenter>;
  if (paper === null) {
    return (
      <FullCenter>
        <EmptyState title="Paper not found" action={<Link href={routes.library} className="text-accent">Back to library</Link>} />
      </FullCenter>
    );
  }
  if (!paper.pdf_storage_path) {
    return (
      <FullCenter>
        <EmptyState
          icon={<FileText size={24} />}
          title="No PDF attached yet"
          action={<Link href={routes.paper(id)} className="text-accent">Attach a PDF</Link>}
        >
          Add the PDF to this paper to start reading.
        </EmptyState>
      </FullCenter>
    );
  }

  const total = doc?.numPages ?? paper.page_count ?? 0;
  const isBookmarked = bookmarks.some((b) => b.page_number === page);
  const theme = prefs.theme;
  const sepia = theme === "sepia";
  const nearEnd = total > 0 && page === total && offset > 0.85 && paper.reading_status !== "completed";

  return (
    <div
      className={cn("fixed inset-0 flex flex-col", theme === "dark" && "dark reader-dark", sepia && "reader-sepia")}
      style={{
        background: sepia ? "#efe6d2" : "var(--reader-bg)",
        ...(sepia && prefs.mode === "text" ? { ["--ink" as string]: "#3b2f22", ["--line" as string]: "#dccfb4" } : {}),
      }}
    >
      {/* Top bar */}
      <header
        className={cn(
          "pt-safe absolute inset-x-0 top-0 z-30 border-b border-line bg-surface/92 backdrop-blur-md transition-transform duration-300",
          !chrome && "-translate-y-full",
          sepia && "bg-[#f6efdf]/95",
        )}
      >
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-1 px-2">
          <IconButton label="Back" onClick={() => (history.length > 1 ? router.back() : router.push(routes.paper(id)))}>
            <ArrowLeft size={20} />
          </IconButton>
          <Link href={routes.paper(id)} className="min-w-0 flex-1 px-1">
            <p className="truncate font-serif text-[15px] font-medium text-ink">{paper.title}</p>
          </Link>
          <IconButton
            label={prefs.mode === "pdf" ? "Switch to text mode" : "Switch to PDF mode"}
            active={prefs.mode === "text"}
            onClick={() => {
              if (prefs.mode === "pdf" && !pages) {
                if (textFailed) return toast("Couldn't extract text from this PDF (it may be scanned).", { tone: "error" });
                toast("Preparing text mode…");
              }
              setStart({ page, offset: 0 });
              setPrefs({ mode: prefs.mode === "pdf" ? "text" : "pdf" });
            }}
          >
            <FileText size={19} />
          </IconButton>
          <IconButton label="Ask AI" onClick={() => setAsk({ passage: null, page })}>
            <Sparkles size={19} />
          </IconButton>
          <IconButton label="Search in paper" onClick={() => setSearchOpen(true)}>
            <Search size={19} />
          </IconButton>
          <IconButton
            label={isBookmarked ? "Remove bookmark" : "Bookmark this page"}
            active={isBookmarked}
            onClick={async () => {
              const on = await toggleBookmark(id, page);
              toast(on ? `Bookmarked page ${page}` : "Bookmark removed");
            }}
          >
            <BookmarkIcon size={19} className={isBookmarked ? "fill-current" : ""} />
          </IconButton>
          <IconButton
            label={notebook ? "Close notebook" : "Notebook: write on the paper"}
            active={notebook}
            onClick={() => (notebook ? setNotebook(false) : openNotebook())}
          >
            <NotebookPen size={19} />
          </IconButton>
          <IconButton label="Display settings" onClick={() => setDisplayOpen(true)}>
            <CaseSensitive size={21} />
          </IconButton>
          <IconButton label="Notes and contents" onClick={() => setPanel("notebook")}>
            <ListTree size={19} />
          </IconButton>
        </div>
      </header>

      {/* Document */}
      <div className="min-h-0 flex-1">
        {loadError ? (
          <FullCenter>
            <EmptyState title="Couldn't open the PDF" action={<Link href={routes.paper(id)} className="text-accent">Paper details</Link>}>
              {loadError}
            </EmptyState>
          </FullCenter>
        ) : !doc || !start ? (
          <FullCenter>
            <Spinner />
          </FullCenter>
        ) : prefs.mode === "text" ? (
          pages ? (
            <ReflowView
              ref={viewer}
              pages={pages}
              highlights={highlights}
              aiHighlightIds={aiHighlightIds}
              textSize={prefs.textSize}
              initialPage={start.page}
              initialOffset={start.offset}
              onPosition={onPosition}
              onSelection={onSelection}
              onHighlightTap={onHighlightTap}
              onTap={onTap}
              onScrollDir={onScrollDir}
            />
          ) : (
            <FullCenter>
              {textFailed ? (
                <EmptyState title="No text available">
                  This PDF doesn&apos;t contain extractable text (it may be a scan). Switch back to PDF mode to read it.
                </EmptyState>
              ) : (
                <div className="flex items-center gap-2 text-sm text-ink-3">
                  <Spinner size={16} /> Extracting text…
                </div>
              )}
            </FullCenter>
          )
        ) : (
          <PdfView
            ref={viewer}
            doc={doc}
            highlights={highlights}
            aiHighlightIds={aiHighlightIds}
            zoom={prefs.zoom}
            onZoom={onZoom}
            initialPage={start.page}
            initialOffset={start.offset}
            onPosition={onPosition}
            onSelection={onSelection}
            onHighlightTap={onHighlightTap}
            onTap={onTap}
            onScrollDir={onScrollDir}
            notebook={notebook}
            renderOverlay={(geo, scroller) => (
              <InkOverlay
                scroller={scroller}
                geo={geo}
                store={ink}
                tools={inkTools}
                active={notebook}
                dark={theme === "dark"}
                selection={inkSel}
                onSelection={setInkSel}
              />
            )}
          />
        )}
      </div>

      {notebook && (
        <InkToolbar
          tools={inkTools}
          store={ink}
          hasSelection={!!inkSel}
          onDeleteSelection={deleteInkSelection}
          onClose={() => setNotebook(false)}
          className={cn(
            "fixed left-1/2 z-40 -translate-x-1/2 transition-[top] duration-300",
            chrome ? "top-[calc(env(safe-area-inset-top)+64px)]" : "top-[calc(env(safe-area-inset-top)+8px)]",
          )}
        />
      )}

      {/* Bottom bar */}
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end justify-between px-4 pb-[max(1rem,env(safe-area-inset-bottom))] transition-all duration-300",
          !chrome && "translate-y-4 opacity-0",
        )}
      >
        {notebook ? (
          <div className="w-12" />
        ) : (
          <button
            onClick={openNotebook}
            className="pointer-events-auto grid h-12 w-12 place-items-center rounded-2xl border border-line bg-surface/95 text-accent shadow-pop backdrop-blur transition active:scale-95"
            aria-label="Open notebook"
            title="Notebook: write and draw on the paper"
          >
            <NotebookPen size={20} />
          </button>
        )}
        <div className="pointer-events-auto flex flex-col items-center gap-2">
          {nearEnd && (
            <button
              onClick={async () => {
                await setStatus(id, "completed");
                toast("Marked as finished");
              }}
              className="rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-accent-ink shadow-pop"
            >
              Finished? Mark as read
            </button>
          )}
          {total > 0 && (
            <button
              onClick={() => setJumpOpen(true)}
              className="rounded-full border border-line bg-surface/95 px-4 py-2 text-[13px] text-ink-2 tabular-nums shadow-card backdrop-blur"
              aria-label="Go to page"
            >
              {page} / {total}
            </button>
          )}
        </div>
        <button
          onClick={() => setQuickNote({ note: null })}
          className="pointer-events-auto grid h-12 w-12 place-items-center rounded-2xl bg-accent text-accent-ink shadow-pop transition active:scale-95"
          aria-label="Quick thought"
          title="Quick thought"
        >
          <PenLine size={20} />
        </button>
      </div>

      {selection && (
        <SelectionBar
          sel={selection}
          onHighlight={(c) => void highlight(c)}
          onNote={() => void highlight("yellow", true)}
          onCopy={async () => {
            await navigator.clipboard?.writeText(selection.text).catch(() => {});
            toast("Copied");
          }}
          onAsk={() => {
            setAsk({ passage: selection.text, page: selection.page, rects: selection.rects });
            document.getSelection()?.removeAllRanges();
            setSelection(null);
          }}
        />
      )}

      <Sheet open={displayOpen} onClose={() => setDisplayOpen(false)} title="Display" size="sm">
        <div className="space-y-6">
          <div>
            <p className="mb-2 text-[13px] font-medium text-ink-2">Mode</p>
            <Segmented
              value={prefs.mode}
              options={[
                { value: "pdf", label: "Original PDF" },
                { value: "text", label: "Reflowed text" },
              ]}
              onChange={(m) => {
                setStart({ page, offset: 0 });
                setPrefs({ mode: m as "pdf" | "text" });
              }}
            />
          </div>
          <div>
            <p className="mb-2 text-[13px] font-medium text-ink-2">Page tone</p>
            <Segmented
              value={theme}
              options={[
                { value: "light", label: "Light" },
                { value: "sepia", label: "Sepia" },
                { value: "dark", label: "Dark" },
              ]}
              onChange={(t) => setPrefs({ theme: t as ReaderTheme })}
            />
          </div>
          {prefs.mode === "pdf" ? (
            <Stepper
              label="Zoom"
              value={`${Math.round(prefs.zoom * 100)}%`}
              onMinus={() => onZoom(Math.round((prefs.zoom - 0.1) * 100) / 100)}
              onPlus={() => onZoom(Math.round((prefs.zoom + 0.1) * 100) / 100)}
              onReset={() => onZoom(1)}
              resetLabel="Fit width"
            />
          ) : (
            <Stepper
              label="Text size"
              value={`${prefs.textSize}px`}
              onMinus={() => setPrefs({ textSize: Math.max(14, prefs.textSize - 1) })}
              onPlus={() => setPrefs({ textSize: Math.min(30, prefs.textSize + 1) })}
              onReset={() => setPrefs({ textSize: 19 })}
              resetLabel="Default"
            />
          )}
          <p className="text-[12px] leading-relaxed text-ink-3">
            Tip: pinch to zoom on your phone, or hold Ctrl and scroll on a computer. Reflowed text is extracted from
            the PDF; figures and equations are best viewed in the original.
          </p>
        </div>
      </Sheet>

      <SearchSheet
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        pages={pages}
        onPick={(p, q) => {
          setSearchOpen(false);
          setTimeout(() => viewer.current?.showSearchHit(p, q), 80);
        }}
      />
      <PageJumpSheet open={jumpOpen} onClose={() => setJumpOpen(false)} page={page} total={total || 1} onGo={goToPage} />
      <ReaderPanel
        open={panel !== null}
        onClose={() => setPanel(null)}
        tab={panel ?? "notebook"}
        setTab={setPanel}
        doc={doc}
        paperId={id}
        highlights={highlights}
        notes={notes}
        bookmarks={bookmarks}
        onGoPage={goToPage}
        onOpenHighlight={(hid) => {
          setPanel(null);
          setTimeout(() => viewer.current?.flashHighlight(hid), 80);
        }}
        onOpenNote={(n) => {
          setPanel(null);
          if (n.page_number) goToPage(n.page_number);
          setQuickNote({ note: n });
        }}
      />
      <NoteSheet
        open={!!quickNote}
        onClose={() => setQuickNote(null)}
        note={quickNote?.note}
        paperId={id}
        page={page}
      />
      <AskAiSheet
        open={!!ask}
        onClose={() => setAsk(null)}
        paper={paper}
        page={ask?.page}
        passage={ask?.passage}
        rects={ask?.rects}
        highlightId={ask?.highlightId}
      />
      <HighlightSheet
        highlight={highlights.find((h) => h.id === hlOpen?.id) ?? null}
        onClose={() => setHlOpen(null)}
        showGoTo={false}
        autoFocusNote={hlOpen?.focus}
        onAskAi={(h) => {
          setHlOpen(null);
          setAsk({ passage: h.selected_text, page: h.page_number, rects: h.rects, highlightId: h.id });
        }}
      />
    </div>
  );
}

function FullCenter({ children }: { children: React.ReactNode }) {
  return <div className="grid h-full min-h-dvh place-items-center px-6">{children}</div>;
}

function Segmented({
  value,
  options,
  onChange,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="grid rounded-xl bg-surface-2 p-1" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cn(
            "h-9 rounded-lg text-[13px] transition-colors",
            value === o.value ? "bg-surface font-medium text-ink shadow-sm" : "text-ink-2",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Stepper({
  label,
  value,
  onMinus,
  onPlus,
  onReset,
  resetLabel,
}: {
  label: string;
  value: string;
  onMinus: () => void;
  onPlus: () => void;
  onReset: () => void;
  resetLabel: string;
}) {
  return (
    <div>
      <p className="mb-2 text-[13px] font-medium text-ink-2">{label}</p>
      <div className="flex items-center gap-2">
        <IconButton label={`Decrease ${label.toLowerCase()}`} onClick={onMinus} className="border border-line">
          <Minus size={16} />
        </IconButton>
        <span className="w-16 text-center text-sm tabular-nums">{value}</span>
        <IconButton label={`Increase ${label.toLowerCase()}`} onClick={onPlus} className="border border-line">
          <Plus size={16} />
        </IconButton>
        <button onClick={onReset} className="ml-auto text-[13px] text-accent">
          {resetLabel}
        </button>
      </div>
    </div>
  );
}
