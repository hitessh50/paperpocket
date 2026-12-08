"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Search as SearchIcon } from "lucide-react";
import { searchAll, type SearchResults } from "@/lib/data/search";
import { formatAuthors } from "@/lib/format";
import { routes } from "@/lib/nav";
import { HighlightItem, NoteItem } from "@/components/notes/AnnotationItems";
import { HighlightSheet } from "@/components/notes/HighlightSheet";
import { NoteSheet } from "@/components/notes/NoteSheet";
import { PaperRow } from "@/components/library/PaperCard";
import { useAllHighlights } from "@/lib/data/hooks";
import { Input } from "@/components/ui/Input";
import { EmptyState, SectionHeader, Spinner } from "@/components/ui/misc";
import type { Note } from "@/lib/types";

export default function SearchPage() {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; r: SearchResults } | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [hlId, setHlId] = useState<string | null>(null);
  const allHighlights = useAllHighlights();
  const router = useRouter();
  const query = q.trim();
  // Results belong to the query they were computed for; anything else is stale.
  const results = query && found?.q === query ? found.r : null;
  const busy = !!query && found?.q !== query;

  useEffect(() => {
    if (!query) return;
    let stale = false;
    const t = setTimeout(() => {
      void searchAll(query).then((r) => {
        if (!stale) setFound({ q: query, r });
      });
    }, 220);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query]);

  const total = results
    ? results.papers.length + results.notes.length + results.highlights.length + results.passages.length + results.vault.length
    : 0;

  return (
    <div className="mx-auto max-w-3xl px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-12 sm:px-8 sm:pt-10">
      <div className="mb-5 flex items-center gap-1">
        <button
          onClick={() => (history.length > 1 ? router.back() : router.push(routes.home))}
          aria-label="Back"
          className="-ml-2 grid h-10 w-10 place-items-center rounded-full text-ink-2 hover:bg-surface-2 md:hidden"
        >
          <ArrowLeft size={20} />
        </button>
        <h1 className="font-serif text-[2rem] leading-tight font-medium tracking-tight">Search</h1>
      </div>
      <div className="relative">
        <SearchIcon size={17} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" />
        <Input
          autoFocus
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Titles, authors, abstracts, full text, tags, notes…"
          className="h-12 pl-10 text-[16px]"
        />
        {busy && <Spinner size={16} className="absolute top-1/2 right-3.5 -translate-y-1/2" />}
      </div>

      {!query ? (
        <p className="mt-10 text-center text-sm leading-relaxed text-ink-3">
          Search everything you&apos;ve saved and written, including the full text of your papers.
          <br />
          Tip: try a phrase you remember from a note months ago.
        </p>
      ) : !results ? null : total === 0 ? (
        <EmptyState icon={<SearchIcon size={22} />} title="Nothing found">
          No papers, notes or passages match “{q}”.
        </EmptyState>
      ) : (
        <div className="mt-8 space-y-10">
          {results.papers.length > 0 && (
            <section>
              <SectionHeader title={`Papers · ${results.papers.length}`} />
              <div className="-mx-3 divide-y divide-line/70">
                {results.papers.slice(0, 30).map((h) => (
                  <PaperRow key={h.paper.id} paper={h.paper} />
                ))}
              </div>
            </section>
          )}
          {results.vault.length > 0 && (
            <section data-testid="search-vault">
              <SectionHeader title={`Vault · ${results.vault.length}`} />
              <div className="space-y-2">
                {results.vault.slice(0, 30).map(({ note, snippet }) => (
                  <Link
                    key={note.id}
                    href={routes.vaultNote(note.id)}
                    className="block rounded-xl border border-line bg-surface p-3 hover:border-line-strong"
                  >
                    <span className="font-serif text-[16px] font-medium text-ink">{note.title}</span>
                    {snippet && <span className="mt-1 line-clamp-2 block text-[13px] text-ink-3">{snippet}</span>}
                  </Link>
                ))}
              </div>
            </section>
          )}
          {(results.notes.length > 0 || results.highlights.length > 0) && (
            <section>
              <SectionHeader title={`Your notes · ${results.notes.length + results.highlights.length}`} />
              <div className="space-y-3">
                {results.highlights.slice(0, 30).map(({ highlight, paper }) => (
                  <HighlightItem key={highlight.id} h={highlight} paperTitle={paper?.title} onOpen={() => setHlId(highlight.id)} />
                ))}
                {results.notes.slice(0, 30).map(({ note: n, paper }) =>
                  n.note_type === "paper" && n.paper_id ? (
                    <NoteItem key={n.id} n={n} paperTitle={paper?.title} onOpen={() => router.push(routes.paper(n.paper_id!))} />
                  ) : (
                    <NoteItem key={n.id} n={n} paperTitle={paper?.title} onOpen={() => setNote(n)} />
                  ),
                )}
              </div>
            </section>
          )}
          {results.passages.length > 0 && (
            <section>
              <SectionHeader title={`In the text · ${results.passages.length}`} />
              <ul className="space-y-2">
                {results.passages.map((p, i) => (
                  <li key={i}>
                    <Link
                      href={routes.read(p.paper.id, { page: p.page })}
                      className="block rounded-2xl border border-line bg-surface p-4 transition-shadow hover:shadow-card"
                    >
                      <p className="font-serif text-[15px] leading-relaxed text-ink-2">
                        {p.snippet.slice(0, p.start)}
                        <mark className="rounded bg-accent-soft px-0.5 text-ink">{p.snippet.slice(p.start, p.end)}</mark>
                        {p.snippet.slice(p.end)}
                      </p>
                      <p className="mt-2 text-[12px] text-ink-3">
                        <span className="font-medium text-accent">Page {p.page}</span> · {p.paper.title} ·{" "}
                        {formatAuthors(p.paper.authors, 1)}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      <NoteSheet open={!!note} onClose={() => setNote(null)} note={note} paperId={note?.paper_id ?? null} />
      <HighlightSheet highlight={allHighlights?.find((h) => h.id === hlId) ?? null} onClose={() => setHlId(null)} />
    </div>
  );
}
