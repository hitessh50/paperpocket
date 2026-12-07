"use client";
import Link from "next/link";
import { BookmarkIcon, FileText, MessageSquareText, Sparkles } from "lucide-react";
import { relativeDate } from "@/lib/format";
import { routes } from "@/lib/nav";
import { NOTE_TYPE_LABEL, type Highlight, type Note } from "@/lib/types";
import { cn } from "@/components/ui/cn";
import { sanitizeHtml } from "@/lib/sanitize";

const hlBorder: Record<string, string> = {
  yellow: "border-yellow-400",
  green: "border-green-400",
  blue: "border-blue-400",
  pink: "border-pink-400",
};

export function HighlightItem({
  h,
  paperTitle,
  onOpen,
}: {
  h: Highlight;
  paperTitle?: string;
  onOpen: () => void;
}) {
  return (
    <div className="group rounded-2xl border border-line bg-surface p-4 transition-shadow hover:shadow-card">
      <button onClick={onOpen} className="block w-full text-left">
        <blockquote className={cn("border-l-[3px] pl-3 font-serif text-[16px] leading-relaxed text-ink", hlBorder[h.color])}>
          {h.selected_text}
        </blockquote>
        {h.annotation && (
          <p className="mt-3 flex gap-2 text-[14px] leading-relaxed text-ink-2">
            <MessageSquareText size={15} className="mt-0.5 shrink-0 text-accent" />
            <span className="whitespace-pre-wrap">{h.annotation}</span>
          </p>
        )}
      </button>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
        <Link
          href={routes.read(h.paper_id, { page: h.page_number, hl: h.id })}
          className="font-medium text-accent hover:underline"
        >
          Page {h.page_number} →
        </Link>
        {paperTitle && (
          <Link href={routes.paper(h.paper_id)} className="line-clamp-1 max-w-[60%] hover:text-ink">
            {paperTitle}
          </Link>
        )}
        <span>{relativeDate(h.created_at)}</span>
      </div>
    </div>
  );
}

export function NoteItem({ n, paperTitle, onOpen }: { n: Note; paperTitle?: string; onOpen: () => void }) {
  const ai = n.note_type === "ai";
  const Icon = ai ? Sparkles : n.note_type === "paper" ? FileText : n.note_type === "page" ? BookmarkIcon : MessageSquareText;
  return (
    <div
      className={cn(
        "rounded-2xl border p-4 transition-shadow hover:shadow-card",
        ai ? "border-dashed border-accent/40 bg-accent-soft/30" : "border-line bg-surface",
      )}
    >
      {ai && (
        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium tracking-[0.06em] text-accent uppercase">
          <Sparkles size={12} /> AI answer · {n.source ?? "AI"} · not your words, verify against the paper
        </p>
      )}
      {ai && n.selected_text && (
        <blockquote className="mb-2 line-clamp-2 border-l-2 border-line-strong pl-3 font-serif text-[14px] text-ink-2 italic">
          {n.selected_text}
        </blockquote>
      )}
      <button onClick={onOpen} className="block w-full text-left">
        {n.note_type === "paper" ? (
          <div
            className="note-render line-clamp-6 font-serif text-[16px] leading-relaxed text-ink [&_h1]:text-lg [&_h2]:text-base [&>*+*]:mt-1.5"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(n.content) }}
          />
        ) : (
          <p className={cn("line-clamp-6 leading-relaxed whitespace-pre-wrap text-ink", ai ? "font-sans text-[14.5px]" : "font-serif text-[16px]")}>
            {n.content_text}
          </p>
        )}
      </button>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
        <span className="inline-flex items-center gap-1">
          <Icon size={12} /> {NOTE_TYPE_LABEL[n.note_type]}
        </span>
        {n.page_number && n.paper_id && (
          <Link
            href={routes.read(n.paper_id, { page: n.page_number, hl: n.highlight_id ?? undefined })}
            className="font-medium text-accent hover:underline"
          >
            Page {n.page_number} →
          </Link>
        )}
        {paperTitle && n.paper_id && (
          <Link href={routes.paper(n.paper_id)} className="line-clamp-1 max-w-[60%] hover:text-ink">
            {paperTitle}
          </Link>
        )}
        <span>{relativeDate(n.updated_at)}</span>
      </div>
    </div>
  );
}
