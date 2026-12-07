"use client";
import Link from "next/link";
import type { Paper } from "@/lib/types";
import { ShelfCard } from "@/components/library/PaperCard";
import { SectionHeader } from "@/components/ui/misc";

export function Shelf({ title, papers, href }: { title: string; papers: Paper[]; href?: string }) {
  if (!papers.length) return null;
  return (
    <section className="animate-fade-up">
      <SectionHeader
        title={title}
        action={
          href && (
            <Link href={href} className="text-[13px] text-ink-3 hover:text-ink">
              See all
            </Link>
          )
        }
      />
      <div className="no-scrollbar -mx-5 flex gap-4 overflow-x-auto px-5 pb-2 sm:-mx-8 sm:px-8">
        {papers.map((p) => (
          <ShelfCard key={p.id} paper={p} />
        ))}
      </div>
    </section>
  );
}
