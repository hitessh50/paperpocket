"use client";
import Link from "next/link";
import { useMemo } from "react";
import { BookOpen, NotebookPen, Plus, Search, Settings } from "lucide-react";
import { APP_NAME } from "@/lib/config";
import { useAllHighlights, useAllNotes, usePapers } from "@/lib/data/hooks";
import { greeting, relativeDate, snippet } from "@/lib/format";
import { routes } from "@/lib/nav";
import { ContinueCard } from "@/components/library/PaperCard";
import { Shelf } from "@/components/home/Shelf";
import { ReadingHeatmap } from "@/components/activity/ReadingHeatmap";
import { BackupNudge } from "@/components/home/BackupNudge";
import { ImportNudge } from "@/components/home/ImportNudge";
import { Resurface } from "@/components/home/Resurface";
import { Logo } from "@/components/layout/Logo";
import { EmptyState, SectionHeader, Spinner } from "@/components/ui/misc";

export default function HomePage() {
  const papers = usePapers();
  const notes = useAllNotes();
  const highlights = useAllHighlights();

  const sections = useMemo(() => {
    if (!papers) return null;
    const opened = papers
      .filter((p) => p.last_opened_at && p.reading_status !== "completed")
      .sort((a, b) => (b.last_opened_at ?? "").localeCompare(a.last_opened_at ?? ""));
    const hero = opened[0];
    return {
      hero,
      reading: papers
        .filter((p) => p.reading_status === "reading" && p.id !== hero?.id)
        .sort((a, b) => (b.last_opened_at ?? b.created_at).localeCompare(a.last_opened_at ?? a.created_at)),
      queue: papers.filter((p) => p.reading_status === "queue"),
      recent: papers.slice(0, 10),
      completed: papers
        .filter((p) => p.reading_status === "completed")
        .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? "")),
    };
  }, [papers]);

  const thoughts = useMemo(() => {
    const items = [
      ...(notes ?? [])
        .filter((n) => n.content_text.trim())
        .map((n) => ({ id: n.id, text: n.content_text, at: n.updated_at })),
      ...(highlights ?? []).map((h) => ({ id: h.id, text: h.annotation || `“${h.selected_text}”`, at: h.created_at })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    return { count: items.length, latest: items.slice(0, 2) };
  }, [notes, highlights]);

  const today = new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

  return (
    <div className="mx-auto max-w-5xl px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-10 sm:px-8 sm:pt-10">
      <header className="mb-8 flex items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-[12px] font-medium tracking-[0.12em] text-ink-3 uppercase">
            <Logo className="h-5 w-5 md:hidden" />
            {today}
          </p>
          <h1 className="mt-1 font-serif text-[2rem] leading-tight font-medium tracking-[-0.015em] sm:text-[2.4rem]">
            {greeting()}.
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-1 md:hidden">
          <Link
            href={routes.search}
            aria-label="Search"
            className="grid h-10 w-10 place-items-center rounded-full bg-surface-2 text-ink hover:bg-surface-3"
            data-testid="home-search"
          >
            <Search size={19} />
          </Link>
          <Link
            href={routes.settings}
            aria-label="Settings"
            className="grid h-10 w-10 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            <Settings size={20} />
          </Link>
        </div>
      </header>

      <div className="mb-8 empty:hidden">
        <ImportNudge />
      </div>

      {!sections ? (
        <div className="grid h-40 place-items-center">
          <Spinner />
        </div>
      ) : papers!.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-line-strong bg-surface/60">
          <EmptyState
            icon={<BookOpen size={26} />}
            title={`Welcome to ${APP_NAME}`}
            action={
              <Link
                href={routes.add}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-medium text-accent-ink shadow-sm"
              >
                <Plus size={18} /> Add your first paper
              </Link>
            }
          >
            Save a paper from a PDF, a DOI, an arXiv link or any paper page. It will wait here until you have a quiet
            moment to read.
            <span className="mt-3 block text-[13px] text-ink-3">
              Have a backup?{" "}
              <Link href={routes.settings} className="text-accent underline-offset-2 hover:underline">
                Restore it in Settings
              </Link>
            </span>
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-10">
          <BackupNudge papers={papers!} />
          {sections.hero ? (
            <ContinueCard paper={sections.hero} />
          ) : (
            sections.queue[0] && (
              <div className="rounded-[1.75rem] border border-line bg-surface p-5 shadow-card sm:p-7">
                <p className="text-[12px] font-medium tracking-[0.08em] text-accent uppercase">Up next</p>
                <Link href={routes.read(sections.queue[0].id)} className="mt-2 block font-serif text-2xl leading-tight hover:underline">
                  {sections.queue[0].title}
                </Link>
                <p className="mt-2 text-sm text-ink-2">Start reading whenever you&apos;re ready.</p>
              </div>
            )
          )}

          <ReadingHeatmap />

          <Shelf title="Currently reading" papers={sections.reading} href={`${routes.library}?status=reading`} />
          <Shelf title="Reading queue" papers={sections.queue} href={`${routes.library}?status=queue`} />
          <Shelf title="Recently added" papers={sections.recent} href={routes.library} />

          <Resurface highlights={highlights ?? []} papers={papers!} />

          <section className="animate-fade-up">
            <SectionHeader
              title="My notes"
              action={
                <Link href={routes.notes} className="text-[13px] text-ink-3 hover:text-ink">
                  Open
                </Link>
              }
            />
            <Link
              href={routes.notes}
              className="block rounded-[1.5rem] border border-line bg-surface p-5 transition-shadow hover:shadow-card"
            >
              <div className="flex items-center gap-3 text-ink-2">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-accent-soft text-accent">
                  <NotebookPen size={16} />
                </span>
                <span className="text-sm">
                  {thoughts.count === 0
                    ? "Your thoughts, highlights and notes from every paper will gather here."
                    : `${thoughts.count} ${thoughts.count === 1 ? "thought" : "thoughts"} across your library`}
                </span>
              </div>
              {thoughts.latest.map((t) => (
                <div key={t.id} className="mt-4 border-l-2 border-accent/35 pl-3.5">
                  <p className="line-clamp-2 font-serif text-[15px] leading-relaxed text-ink">{snippet(t.text, 160)}</p>
                  <p className="mt-1 text-[11px] text-ink-3">{relativeDate(t.at)}</p>
                </div>
              ))}
            </Link>
          </section>

          <Shelf title="Finished" papers={sections.completed} href={`${routes.library}?status=completed`} />
        </div>
      )}
    </div>
  );
}
