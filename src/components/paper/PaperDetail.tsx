"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  CloudDownload,
  ExternalLink,
  FileUp,
  FolderOpen,
  MoreHorizontal,
  PenLine,
  Quote,
  Plus,
  Sparkles,
  Star,
  Trash2,
  CalendarPlus,
} from "lucide-react";
import { PaperCover } from "@/components/library/PaperCard";
import { MAX_PDF_BYTES } from "@/lib/config";
import { deleteBookmark } from "@/lib/data/bookmarks";
import { getPdfBlob, sha256Hex } from "@/lib/data/files";
import {
  useBookmarks,
  useCollections,
  useHasLocalPdf,
  useHighlights,
  useNotesForPaper,
  usePaper,
  usePaperCollectionIds,
} from "@/lib/data/hooks";
import { attachPdf, deletePaper, setStatus, toggleFavorite, updatePaper } from "@/lib/data/papers";
import { formatBytes, formatDateTime, relativeDate } from "@/lib/format";
import { normalizeDate, yearOf } from "@/lib/metadata/normalize";
import { routes } from "@/lib/nav";
import { ensurePaperText } from "@/lib/pdf/indexer";
import { inspectPdf } from "@/lib/pdf/inspect";
import { READING_STATUSES, type Note } from "@/lib/types";
import { HighlightItem, NoteItem } from "@/components/notes/AnnotationItems";
import { HighlightSheet } from "@/components/notes/HighlightSheet";
import { NotebookEditor } from "@/components/notes/NotebookEditor";
import { NoteSheet } from "@/components/notes/NoteSheet";
import { CollectionPicker } from "./CollectionPicker";
import { AskAiSheet } from "@/components/ai/AskAiSheet";
import { MetadataForm, splitAuthors, splitKeywords, type MetadataDraft } from "./MetadataForm";
import { TagEditor } from "./TagEditor";
import { CiteSheet } from "./CiteSheet";
import { SchedulePaperSheet } from "@/components/plan/SchedulePaperSheet";
import { PaperMentions } from "@/components/vault/PaperMentions";
import { usePaperReadingSeconds } from "@/lib/data/hooks";
import { formatMinutes } from "@/lib/activity/days";
import { Button, IconButton } from "@/components/ui/Button";
import { Menu } from "@/components/ui/Menu";
import { EmptyState, ProgressBar, Spinner } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/Sheet";
import { toast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

type Tab = "notebook" | "highlights" | "notes" | "bookmarks";

export function PaperDetail({ id }: { id: string }) {
  const router = useRouter();
  const paper = usePaper(id);
  const highlights = useHighlights(id);
  const notes = useNotesForPaper(id);
  const bookmarks = useBookmarks(id);
  const hasPdf = useHasLocalPdf(id);
  const collections = useCollections();
  const memberOf = usePaperCollectionIds(id);
  const [tab, setTab] = useState<Tab>("notebook");
  const [abstractOpen, setAbstractOpen] = useState(false);
  const [editing, setEditing] = useState<MetadataDraft | null>(null);
  const [colOpen, setColOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [noteSheet, setNoteSheet] = useState<{ note: Note | null } | null>(null);
  const [hlId, setHlId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [citeOpen, setCiteOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const readSeconds = usePaperReadingSeconds(id);
  const fileRef = useRef<HTMLInputElement>(null);

  if (paper === undefined) {
    return (
      <div className="grid h-60 place-items-center">
        <Spinner />
      </div>
    );
  }
  if (paper === null) {
    return (
      <EmptyState title="Paper not found" action={<Link href={routes.library} className="text-accent">Back to library</Link>}>
        It may have been deleted on another device.
      </EmptyState>
    );
  }

  const shortNotes = (notes ?? []).filter((n) => n.note_type !== "paper");
  const paperCols = (collections ?? []).filter((c) => memberOf?.has(c.id));
  const venue = [paper.publication, yearOf(paper.publication_date)].filter(Boolean).join(" · ");

  async function onAttach(file: File) {
    if (file.size > MAX_PDF_BYTES) return toast("That file is too large.", { tone: "error" });
    setBusy("Attaching PDF…");
    try {
      const [hash, info] = await Promise.all([sha256Hex(file), inspectPdf(file)]);
      await attachPdf(id, { blob: file, hash, pageCount: info.pageCount });
      void ensurePaperText(id, file);
      toast("PDF attached");
    } catch (e) {
      toast((e as Error).message || "Couldn't read that PDF.", { tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  async function saveEdit() {
    if (!editing) return;
    const date = editing.publication_date.trim() ? normalizeDate(editing.publication_date) : null;
    if (!editing.title.trim()) return toast("Title can't be empty.", { tone: "error" });
    if (editing.publication_date.trim() && !date) return toast("Use a date like 2024 or 2024-05-14.", { tone: "error" });
    await updatePaper(id, {
      title: editing.title.trim(),
      authors: splitAuthors(editing.authors),
      publication: editing.publication.trim() || null,
      publication_date: date,
      doi: editing.doi.trim().toLowerCase() || null,
      abstract: editing.abstract.trim() || null,
      keywords: splitKeywords(editing.keywords),
      source_url: editing.source_url.trim() || null,
    });
    setEditing(null);
    toast("Details updated");
  }

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "notebook", label: "Notebook" },
    { id: "highlights", label: "Highlights", count: highlights?.length },
    { id: "notes", label: "Notes", count: shortNotes.length },
    { id: "bookmarks", label: "Bookmarks", count: bookmarks?.length },
  ];

  return (
    <div className="mx-auto max-w-3xl px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-16 sm:px-8 sm:pt-8">
      <div className="mb-4 flex items-center justify-between">
        <IconButton label="Back" onClick={() => (history.length > 1 ? router.back() : router.push(routes.library))} className="-ml-2">
          <ArrowLeft size={20} />
        </IconButton>
        <div className="flex items-center gap-1">
          <IconButton label={paper.is_favorite ? "Unfavourite" : "Favourite"} active={paper.is_favorite} onClick={() => toggleFavorite(id)}>
            <Star size={19} className={paper.is_favorite ? "fill-accent" : ""} />
          </IconButton>
          <Menu
            trigger={(p) => (
              <IconButton label="More" {...p}>
                <MoreHorizontal size={20} />
              </IconButton>
            )}
            items={[
              {
                label: "Edit details",
                icon: <PenLine size={16} />,
                onSelect: () =>
                  setEditing({
                    title: paper.title,
                    authors: paper.authors.join("\n"),
                    publication: paper.publication ?? "",
                    publication_date: paper.publication_date ?? "",
                    doi: paper.doi ?? "",
                    abstract: paper.abstract ?? "",
                    keywords: paper.keywords.join(", "),
                    source_url: paper.source_url ?? "",
                  }),
              },
              { label: "Put in folders", icon: <FolderOpen size={16} />, onSelect: () => setColOpen(true) },
              { label: "Add to reading plan", icon: <CalendarPlus size={16} />, onSelect: () => setPlanOpen(true) },
              { label: "Cite", icon: <Quote size={16} />, onSelect: () => setCiteOpen(true) },
              ...(paper.pdf_storage_path
                ? hasPdf
                  ? []
                  : [
                      {
                        label: "Download for offline",
                        icon: <CloudDownload size={16} />,
                        onSelect: async () => {
                          setBusy("Downloading…");
                          try {
                            const blob = await getPdfBlob(paper);
                            void ensurePaperText(id, blob);
                            toast("Available offline");
                          } catch (e) {
                            toast((e as Error).message, { tone: "error" });
                          } finally {
                            setBusy(null);
                          }
                        },
                      },
                    ]
                : [{ label: "Attach PDF", icon: <FileUp size={16} />, onSelect: () => fileRef.current?.click() }]),
              "divider",
              { label: "Delete paper", icon: <Trash2 size={16} />, danger: true, onSelect: () => setConfirmDelete(true) },
            ]}
          />
        </div>
      </div>

      <header className="animate-fade-up">
        <div className="flex items-start gap-4 sm:gap-6">
          <div className="min-w-0 flex-1">
            {venue && (
              <p className="mb-2 text-[11px] font-semibold tracking-[0.14em] text-accent uppercase">{venue}</p>
            )}
            <h1 className="font-serif text-[1.65rem] leading-[1.18] font-medium tracking-[-0.01em] text-balance sm:text-[2.2rem]">
              {paper.title}
            </h1>
          </div>
          <PaperCover paper={paper} className="w-[4.75rem] sm:w-28" />
        </div>
        {paper.authors.length > 0 && (
          <p className="mt-3 text-[14px] leading-relaxed text-ink-2">{paper.authors.join(", ")}</p>
        )}
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          {paper.doi && (
            <a href={`https://doi.org/${paper.doi}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ink-3 hover:text-accent">
              doi:{paper.doi} <ExternalLink size={12} />
            </a>
          )}
          {paper.source_url && (
            <a href={paper.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ink-3 hover:text-accent">
              Source <ExternalLink size={12} />
            </a>
          )}
        </div>
      </header>

      {/* Reading actions */}
      <section className="mt-6 rounded-[1.5rem] border border-line bg-surface p-4 shadow-card sm:p-5">
        <div className="flex gap-2.5">
          {paper.pdf_storage_path ? (
            <Link
              href={routes.read(id)}
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-[15px] font-medium text-accent-ink shadow-sm transition hover:brightness-110 active:scale-[0.99] sm:flex-none"
            >
              <BookOpen size={18} />
              {paper.last_opened_at ? `Continue · page ${paper.last_read_page}` : "Start reading"}
            </Link>
          ) : (
            <Button variant="primary" size="lg" className="flex-1 sm:flex-none" onClick={() => fileRef.current?.click()}>
              <FileUp size={18} /> Attach PDF to read
            </Button>
          )}
          <Button variant="secondary" size="lg" onClick={() => setAskOpen(true)}>
            <Sparkles size={17} className="text-accent" /> Ask AI
          </Button>
        </div>
        <div role="group" aria-label="Reading status" className="mt-4 grid grid-cols-3 rounded-xl bg-surface-2 p-1">
          {READING_STATUSES.map((s) => (
            <button
              key={s.value}
              type="button"
              aria-pressed={paper.reading_status === s.value}
              onClick={() => setStatus(id, s.value)}
              className={cn(
                "h-8 rounded-lg text-[13px] transition-all",
                paper.reading_status === s.value
                  ? "bg-surface font-medium text-ink shadow-sm"
                  : "text-ink-3 hover:text-ink-2",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        {paper.reading_progress > 0 && (
          <div className="mt-4 flex items-center gap-3 text-[12px] text-ink-3">
            <ProgressBar value={paper.reading_progress} className="max-w-48" />
            <span>{Math.round(paper.reading_progress * 100)}%</span>
          </div>
        )}
        <p className="mt-3 text-[12px] text-ink-3">
          Added {relativeDate(paper.created_at).toLowerCase()}
          {paper.last_opened_at && ` · opened ${relativeDate(paper.last_opened_at).toLowerCase()}`}
          {readSeconds && readSeconds >= 60 ? ` · read for ${formatMinutes(readSeconds / 60)}` : ""}
          {paper.page_count ? ` · ${paper.page_count} pages` : ""}
          {paper.file_size ? ` · ${formatBytes(paper.file_size)}` : ""}
          {paper.pdf_storage_path && hasPdf === false && " · not downloaded on this device"}
        </p>
        {busy && (
          <p className="mt-2 flex items-center gap-2 text-sm text-ink-2">
            <Spinner size={14} /> {busy}
          </p>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onAttach(f);
            e.target.value = "";
          }}
        />
      </section>

      <section className="mt-5 flex flex-wrap items-center gap-2">
        <TagEditor paperId={id} className="contents" />
        <>
          {paperCols.map((c) => (
            <Link key={c.id} href={routes.collection(c.id)} className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] text-ink-2 hover:text-ink">
              <FolderOpen size={13} /> {c.name}
            </Link>
          ))}
          <button
            onClick={() => setColOpen(true)}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-line-strong px-3 text-[13px] text-ink-3 hover:text-ink"
          >
            <Plus size={13} /> Folder
          </button>
        </>
      </section>

      {paper.abstract && (
        <section className="mt-6">
          <h2 className="mb-2 text-[12px] font-medium tracking-[0.08em] text-ink-3 uppercase">Abstract</h2>
          <p className={cn("font-serif text-[16.5px] leading-relaxed text-ink-2", !abstractOpen && "line-clamp-4")}>{paper.abstract}</p>
          {paper.abstract.length > 280 && (
            <button onClick={() => setAbstractOpen((o) => !o)} className="mt-1 text-[13px] text-accent">
              {abstractOpen ? "Show less" : "Read more"}
            </button>
          )}
        </section>
      )}

      {/* Notes & annotations */}
      <section className="mt-8">
        <div className="no-scrollbar -mx-5 flex gap-5 overflow-x-auto border-b border-line px-5 sm:mx-0 sm:px-0" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "-mb-px shrink-0 border-b-2 pt-1 pb-2.5 text-[14px] transition-colors",
                tab === t.id ? "border-accent font-medium text-ink" : "border-transparent text-ink-3 hover:text-ink-2",
              )}
            >
              {t.label}
              {!!t.count && <span className="ml-1.5 text-[12px] text-ink-3">{t.count}</span>}
            </button>
          ))}
        </div>
        <div className="pt-5">
          {tab === "notebook" && <NotebookEditor paperId={id} />}
          {tab === "highlights" &&
            (highlights?.length ? (
              <div className="space-y-3">
                {highlights.map((h) => (
                  <HighlightItem key={h.id} h={h} onOpen={() => setHlId(h.id)} />
                ))}
              </div>
            ) : (
              <p className="py-8 text-center text-sm text-ink-3">Select text while reading to highlight a passage.</p>
            ))}
          {tab === "notes" && (
            <div className="space-y-3">
              <Button variant="subtle" onClick={() => setNoteSheet({ note: null })}>
                <Plus size={16} /> Add a thought
              </Button>
              {shortNotes.map((n) => (
                <NoteItem key={n.id} n={n} onOpen={() => setNoteSheet({ note: n })} />
              ))}
            </div>
          )}
          {tab === "bookmarks" &&
            (bookmarks?.length ? (
              <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
                {bookmarks.map((b) => (
                  <li key={b.id} className="flex items-center justify-between px-4 py-3">
                    <Link href={routes.read(id, { page: b.page_number })} className="text-[15px] hover:text-accent">
                      Page {b.page_number}
                    </Link>
                    <div className="flex items-center gap-3 text-[12px] text-ink-3">
                      {formatDateTime(b.created_at)}
                      <button onClick={() => deleteBookmark(b.id)} aria-label="Remove bookmark" className="hover:text-danger">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-8 text-center text-sm text-ink-3">Tap the bookmark icon while reading to mark a page.</p>
            ))}
        </div>
      </section>

      <PaperMentions paperId={paper.id} title={paper.title} />

      <Sheet
        open={!!editing}
        onClose={() => setEditing(null)}
        title="Edit details"
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={saveEdit}>
              Save
            </Button>
          </div>
        }
      >
        {editing && <MetadataForm value={editing} onChange={setEditing} />}
      </Sheet>

      <CiteSheet paper={paper} open={citeOpen} onClose={() => setCiteOpen(false)} />
      <SchedulePaperSheet paperId={paper.id} open={planOpen} onClose={() => setPlanOpen(false)} />

      <Sheet open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete this paper?" size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>Keep it</Button>
            <Button
              variant="primary"
              className="bg-danger text-white"
              onClick={async () => {
                await deletePaper(id);
                toast("Paper deleted");
                router.replace(routes.library);
              }}
            >
              Delete
            </Button>
          </div>
        }
      >
        <p className="text-sm leading-relaxed text-ink-2">
          The PDF, its highlights, bookmarks and notes will be removed from your library on all devices.
        </p>
      </Sheet>

      <CollectionPicker paperId={id} open={colOpen} onClose={() => setColOpen(false)} />
      <AskAiSheet open={askOpen} onClose={() => setAskOpen(false)} paper={paper} />
      <NoteSheet open={!!noteSheet} onClose={() => setNoteSheet(null)} note={noteSheet?.note} paperId={id} />
      <HighlightSheet highlight={highlights?.find((h) => h.id === hlId) ?? null} onClose={() => setHlId(null)} />
    </div>
  );
}
