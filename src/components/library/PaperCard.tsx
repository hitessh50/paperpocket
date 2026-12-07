"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { Folder, Highlighter, NotebookPen, Star } from "lucide-react";
import type { Paper } from "@/lib/types";
import { formatAuthors, relativeDate } from "@/lib/format";
import { yearOf } from "@/lib/metadata/normalize";
import { routes } from "@/lib/nav";
import { ProgressBar } from "@/components/ui/misc";
import { useThumb } from "@/lib/data/hooks";
import { cn } from "@/components/ui/cn";

const COVER_TINTS = [
  "from-[#efe3d3] to-[#e4d2bb] dark:from-[#2d2620] dark:to-[#251f1a]",
  "from-[#e3e6da] to-[#d3d9c6] dark:from-[#232820] dark:to-[#1d211b]",
  "from-[#e0e4ea] to-[#cfd6e0] dark:from-[#20242a] dark:to-[#1b1f24]",
  "from-[#eadfe3] to-[#dfcdd4] dark:from-[#2a2226] dark:to-[#231c20]",
  "from-[#ece6d6] to-[#e0d6bd] dark:from-[#2a271e] dark:to-[#232019]",
];

function tintFor(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COVER_TINTS[h % COVER_TINTS.length];
}

export function venueLine(p: Paper) {
  return [p.publication, yearOf(p.publication_date)]
    .filter(Boolean)
    .join(" · ");
}

export function statusLabel(p: Paper) {
  if (p.reading_status === "completed") return "Finished";
  if (p.reading_status === "reading")
    return p.page_count
      ? `Page ${p.last_read_page} of ${p.page_count}`
      : "Reading";
  return "To read";
}

/**
 * A paper's cover: its real first page when the PDF is on this device,
 * otherwise a quiet typographic cover.
 */
export function PaperCover({
  paper,
  className,
  compact = false,
}: {
  paper: Paper;
  className?: string;
  compact?: boolean;
}) {
  const thumb = useThumb(paper.id);
  const venue = venueLine(paper);
  return (
    <div
      className={cn(
        "@container relative aspect-[3/4] shrink-0 overflow-hidden rounded-[10px] shadow-card ring-1 ring-black/[0.06] dark:ring-white/[0.06]",
        className,
      )}
    >
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- local data URL, nothing to optimise
        <img
          src={thumb}
          alt=""
          className="h-full w-full bg-white object-cover object-top dark:brightness-[0.86]"
        />
      ) : (
        // Sized in container units so the cover looks the same at any width.
        <div
          className={cn(
            "flex h-full w-full flex-col bg-gradient-to-br p-[10cqw]",
            tintFor(paper.id),
          )}
        >
          {venue && !compact && (
            <p className="line-clamp-1 text-[6.5cqw] font-semibold tracking-[0.14em] text-ink-3 uppercase">
              {venue}
            </p>
          )}
          <p className="mt-[4cqw] line-clamp-5 font-serif text-[10.5cqw] leading-[1.25] font-medium text-ink">
            {paper.title}
          </p>
          {!compact && (
            <>
              <div className="mt-auto mb-[5cqw] h-px w-[22cqw] bg-ink/20" />
              <p className="line-clamp-2 text-[7cqw] leading-snug text-ink-2">
                {formatAuthors(paper.authors, 2)}
              </p>
            </>
          )}
        </div>
      )}
      {/* spine shadow, so it reads as a bound object */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-2 bg-gradient-to-r from-black/[0.10] to-transparent" />
      {paper.is_favorite && (
        <span className="absolute top-1.5 right-1.5 grid h-5 w-5 place-items-center rounded-full bg-surface/90 shadow-sm">
          <Star size={11} className="fill-accent text-accent" />
        </span>
      )}
    </div>
  );
}

/** Book-like card for horizontal shelves. */
export function ShelfCard({ paper }: { paper: Paper }) {
  const reading =
    paper.reading_status === "reading" && paper.reading_progress > 0;
  return (
    <Link
      href={
        paper.reading_status === "queue"
          ? routes.paper(paper.id)
          : routes.read(paper.id)
      }
      className="group block w-[8.25rem] shrink-0 sm:w-36"
    >
      <div className="relative transition-transform duration-300 ease-out group-hover:-translate-y-1 group-active:scale-[0.98]">
        <PaperCover paper={paper} />
        {reading && (
          <div className="absolute inset-x-2 bottom-2 rounded-full bg-black/25 p-[2px] backdrop-blur-sm">
            <ProgressBar
              value={paper.reading_progress}
              className="h-[3px] bg-white/30"
            />
          </div>
        )}
      </div>
      <p className="mt-2.5 line-clamp-2 font-serif text-[14px] leading-snug font-medium text-ink">
        {paper.title}
      </p>
      <p className="mt-0.5 line-clamp-1 text-[11.5px] text-ink-3">
        {statusLabel(paper)}
      </p>
    </Link>
  );
}

/** List row used in the library and search. */
export function PaperRow({
  paper,
  counts,
  tags,
  folders,
  action,
}: {
  paper: Paper;
  counts?: { notes: number; highlights: number };
  tags?: string[];
  /** Folder names shown on the row. */
  folders?: string[];
  /** A control placed beside the row (kept outside the link). */
  action?: ReactNode;
}) {
  const venue = venueLine(paper);
  return (
    <div className="relative">
      <Link
        href={routes.paper(paper.id)}
        className={cn(
          "group flex gap-4 rounded-2xl border border-transparent px-3 py-4 transition-colors hover:border-line hover:bg-surface sm:px-4",
          action ? "pr-14" : null,
        )}
      >
        <PaperCover
          paper={paper}
          compact
          className="w-12 self-start rounded-md sm:w-14"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <h3 className="line-clamp-2 flex-1 font-serif text-[17px] leading-snug font-medium text-ink">
              {paper.title}
            </h3>
            {paper.is_favorite && (
              <Star
                size={14}
                className="mt-1 shrink-0 fill-accent text-accent"
              />
            )}
          </div>
          <p className="mt-1 line-clamp-1 text-[13px] text-ink-2">
            {formatAuthors(paper.authors)}
          </p>
          {venue && (
            <p className="mt-0.5 line-clamp-1 text-[12px] text-ink-3 italic">
              {venue}
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
            <span
              className={cn(
                paper.reading_status === "reading" && "text-accent",
              )}
            >
              {statusLabel(paper)}
            </span>
            {!!counts?.highlights && (
              <span className="flex items-center gap-1">
                <Highlighter size={12} /> {counts.highlights}
              </span>
            )}
            {!!counts?.notes && (
              <span className="flex items-center gap-1">
                <NotebookPen size={12} /> {counts.notes}
              </span>
            )}
            {paper.last_opened_at && (
              <span>
                Opened {relativeDate(paper.last_opened_at).toLowerCase()}
              </span>
            )}
            {folders?.slice(0, 2).map((f) => (
              <span
                key={f}
                className="flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] text-accent"
              >
                <Folder size={11} /> {f}
              </span>
            ))}
            {tags?.slice(0, 3).map((t) => (
              <span
                key={t}
                className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-ink-2"
              >
                #{t}
              </span>
            ))}
          </div>
          {paper.reading_status === "reading" && paper.reading_progress > 0 && (
            <ProgressBar
              value={paper.reading_progress}
              className="mt-3 max-w-56"
            />
          )}
        </div>
      </Link>
      {action && (
        <div className="absolute top-3 right-1 sm:right-2">{action}</div>
      )}
    </div>
  );
}

/** The large "continue where you left off" card. */
export function ContinueCard({ paper }: { paper: Paper }) {
  const pct = Math.round(paper.reading_progress * 100);
  return (
    <Link
      href={routes.read(paper.id)}
      className="group animate-fade-up relative flex gap-5 overflow-hidden rounded-[1.75rem] border border-line bg-surface p-4 shadow-card transition-shadow hover:shadow-pop sm:gap-7 sm:p-6"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-20 h-56 w-56 rounded-full bg-accent/10 blur-3xl"
      />
      <PaperCover paper={paper} className="w-[5.75rem] self-start sm:w-32" />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <p className="text-[11px] font-semibold tracking-[0.14em] text-accent uppercase">
          Continue reading
        </p>
        <h3 className="mt-1.5 line-clamp-3 font-serif text-[1.3rem] leading-[1.2] font-medium text-ink sm:text-[1.65rem]">
          {paper.title}
        </h3>
        <p className="mt-1.5 line-clamp-1 text-[13px] text-ink-2">
          {formatAuthors(paper.authors)}
        </p>
        <div className="mt-auto pt-4">
          <div className="flex items-baseline justify-between gap-3 text-[12px] text-ink-3">
            <span>
              Page {paper.last_read_page}
              {paper.page_count ? ` of ${paper.page_count}` : ""}
              {paper.last_opened_at
                ? ` · ${relativeDate(paper.last_opened_at)}`
                : ""}
            </span>
            <span className="font-medium text-ink-2 tabular-nums">{pct}%</span>
          </div>
          <ProgressBar value={paper.reading_progress} className="mt-2" />
        </div>
      </div>
    </Link>
  );
}
