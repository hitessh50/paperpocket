"use client";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { dayKey } from "@/lib/activity/days";
import { routes } from "@/lib/nav";
import type { Highlight, Paper } from "@/lib/types";
import { IconButton } from "@/components/ui/Button";

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * One passage you highlighted, brought back each day (the same one all day,
 * a different one tomorrow), so old ideas resurface without searching.
 */
export function Resurface({ highlights, papers }: { highlights: Highlight[]; papers: Paper[] }) {
  const [shift, setShift] = useState(0);
  const pool = useMemo(() => {
    const ids = new Set(papers.map((p) => p.id));
    return highlights
      .filter((h) => h.selected_text.trim().length > 20 && ids.has(h.paper_id))
      .sort((a, b) => a.id.localeCompare(b.id));
  }, [highlights, papers]);
  const [today] = useState(() => dayKey());
  if (pool.length === 0) return null;
  const h = pool[(hash(today) + shift) % pool.length];
  const paper = papers.find((p) => p.id === h.paper_id);

  return (
    <section aria-labelledby="resurface-heading" className="animate-fade-up">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="resurface-heading" className="font-serif text-[1.3rem] font-medium">
          From your highlights
        </h2>
        {pool.length > 1 && (
          <IconButton label="Show another" onClick={() => setShift((s) => s + 1)}>
            <RefreshCw size={16} />
          </IconButton>
        )}
      </div>
      <Link
        href={routes.read(h.paper_id, { page: h.page_number, hl: h.id })}
        className="block rounded-[1.5rem] border border-line bg-surface p-5 transition-shadow hover:shadow-card"
      >
        <blockquote className="border-l-2 border-accent/50 pl-4 font-serif text-[16px] leading-relaxed text-ink">
          <p className="line-clamp-6">{h.selected_text}</p>
        </blockquote>
        {h.annotation && <p className="mt-3 text-[14px] leading-relaxed text-ink-2">{h.annotation}</p>}
        <p className="mt-3 truncate text-[12px] text-ink-3">
          {paper?.title} · p. {h.page_number}
        </p>
      </Link>
    </section>
  );
}
