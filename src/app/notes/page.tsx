"use client";
import { useMemo, useState } from "react";
import { NotebookPen, Plus, Search } from "lucide-react";
import { terms } from "@/lib/data/search";
import { useAllHighlights, useAllNotes, usePaperTagMap, usePapers, useTags } from "@/lib/data/hooks";
import type { Highlight, Note } from "@/lib/types";
import { HighlightItem, NoteItem } from "@/components/notes/AnnotationItems";
import { HighlightSheet } from "@/components/notes/HighlightSheet";
import { NotebookEditor } from "@/components/notes/NotebookEditor";
import { NoteSheet } from "@/components/notes/NoteSheet";
import { Button } from "@/components/ui/Button";
import { Input, inputClass } from "@/components/ui/Input";
import { Chip, EmptyState, Spinner } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/Sheet";
import { cn } from "@/components/ui/cn";
import { NotesTabs } from "@/components/vault/NotesTabs";

type Kind = "all" | "notebooks" | "thoughts" | "highlights" | "ai";
type Item = { kind: "note"; at: string; note: Note } | { kind: "hl"; at: string; hl: Highlight };

function bucket(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (d.toDateString() === now.toDateString()) return "Today";
  if (days < 7) return "This week";
  if (days < 31) return "This month";
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

export default function NotesPage() {
  const notes = useAllNotes();
  const highlights = useAllHighlights();
  const papers = usePapers();
  const tags = useTags();
  const tagMap = usePaperTagMap();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [paperId, setPaperId] = useState("");
  const [tagId, setTagId] = useState("");
  const [noteSheet, setNoteSheet] = useState<{ note: Note | null } | null>(null);
  const [notebookOf, setNotebookOf] = useState<string | null>(null);
  const [hlId, setHlId] = useState<string | null>(null);

  const paperById = useMemo(() => new Map((papers ?? []).map((p) => [p.id, p])), [papers]);

  const items = useMemo(() => {
    if (!notes || !highlights) return null;
    const ts = terms(q);
    const matchPaper = (pid: string | null) => {
      if (pid && !paperById.has(pid)) return false; // paper deleted
      if (paperId && pid !== paperId) return false;
      if (tagId && (!pid || !tagMap?.get(pid)?.includes(tagId))) return false;
      return true;
    };
    const has = (s: string) => ts.every((t) => s.toLowerCase().includes(t));
    const out: Item[] = [];
    if (kind !== "highlights") {
      for (const n of notes) {
        if (!n.content_text.trim()) continue;
        if (kind === "notebooks" && n.note_type !== "paper") continue;
        if (kind === "thoughts" && (n.note_type === "paper" || n.note_type === "ai")) continue;
        if (kind === "ai" && n.note_type !== "ai") continue;
        if (!matchPaper(n.paper_id)) continue;
        const title = n.paper_id ? paperById.get(n.paper_id)?.title ?? "" : "";
        if (ts.length && !has(`${n.content_text} ${n.selected_text ?? ""} ${title}`)) continue;
        out.push({ kind: "note", at: n.updated_at, note: n });
      }
    }
    if (kind === "all" || kind === "highlights") {
      // (AI answers are notes; highlights are listed only for these two filters.)
      for (const h of highlights) {
        if (!matchPaper(h.paper_id)) continue;
        if (ts.length && !has(`${h.selected_text} ${h.annotation ?? ""} ${paperById.get(h.paper_id)?.title ?? ""}`)) continue;
        out.push({ kind: "hl", at: h.updated_at, hl: h });
      }
    }
    return out.sort((a, b) => b.at.localeCompare(a.at));
  }, [notes, highlights, q, kind, paperId, tagId, paperById, tagMap]);

  const grouped = useMemo(() => {
    const g: { label: string; items: Item[] }[] = [];
    for (const it of items ?? []) {
      const label = bucket(it.at);
      if (g[g.length - 1]?.label !== label) g.push({ label, items: [] });
      g[g.length - 1].items.push(it);
    }
    return g;
  }, [items]);

  const kinds: { value: Kind; label: string }[] = [
    { value: "all", label: "Everything" },
    { value: "highlights", label: "Highlights" },
    { value: "thoughts", label: "Thoughts" },
    { value: "notebooks", label: "Notebooks" },
    { value: "ai", label: "AI answers" },
  ];

  return (
    <div className="mx-auto max-w-3xl px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-12 sm:px-8 sm:pt-10">
      <header className="mb-5 flex items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-[2rem] leading-tight font-medium tracking-tight">Notes</h1>
          <p className="mt-1 text-[13px] text-ink-3">Every thought, highlight and notebook from your papers</p>
        </div>
        <Button variant="subtle" onClick={() => setNoteSheet({ note: null })}>
          <Plus size={16} /> Thought
        </Button>
      </header>
      <NotesTabs active="papers" />

      <div className="relative mb-3">
        <Search size={16} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your notes" className="pl-10" />
      </div>
      <div className="no-scrollbar -mx-5 mb-3 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:px-0">
        {kinds.map((k) => (
          <Chip key={k.value} active={kind === k.value} onClick={() => setKind(k.value)}>
            {k.label}
          </Chip>
        ))}
      </div>
      <div className="mb-6 grid grid-cols-2 gap-2">
        <select value={paperId} onChange={(e) => setPaperId(e.target.value)} className={cn(inputClass, "h-10 py-0 text-[13px]")} aria-label="Filter by paper">
          <option value="">All papers</option>
          {(papers ?? [])
            .slice()
            .sort((a, b) => a.title.localeCompare(b.title))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.title.length > 60 ? p.title.slice(0, 60) + "…" : p.title}
              </option>
            ))}
        </select>
        <select value={tagId} onChange={(e) => setTagId(e.target.value)} className={cn(inputClass, "h-10 py-0 text-[13px]")} aria-label="Filter by tag">
          <option value="">All tags</option>
          {(tags ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              #{t.name}
            </option>
          ))}
        </select>
      </div>

      {!items ? (
        <div className="grid h-40 place-items-center">
          <Spinner />
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={<NotebookPen size={24} />} title={q || paperId || tagId || kind !== "all" ? "No matching notes" : "No notes yet"}>
          {q || paperId || tagId || kind !== "all"
            ? "Try a different word or filter."
            : "Highlight a passage, jot a quick thought while reading, or write in a paper's notebook. It all gathers here."}
        </EmptyState>
      ) : (
        <div className="space-y-8">
          {grouped.map((g) => (
            <section key={g.label}>
              <h2 className="mb-3 text-[12px] font-medium tracking-[0.08em] text-ink-3 uppercase">{g.label}</h2>
              <div className="space-y-3">
                {g.items.map((it) =>
                  it.kind === "hl" ? (
                    <HighlightItem key={it.hl.id} h={it.hl} paperTitle={paperById.get(it.hl.paper_id)?.title} onOpen={() => setHlId(it.hl.id)} />
                  ) : (
                    <NoteItem
                      key={it.note.id}
                      n={it.note}
                      paperTitle={it.note.paper_id ? paperById.get(it.note.paper_id)?.title : undefined}
                      onOpen={() =>
                        it.note.note_type === "paper" && it.note.paper_id
                          ? setNotebookOf(it.note.paper_id)
                          : setNoteSheet({ note: it.note })
                      }
                    />
                  ),
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      <NoteSheet open={!!noteSheet} onClose={() => setNoteSheet(null)} note={noteSheet?.note} paperId={noteSheet?.note?.paper_id ?? null} />
      <HighlightSheet highlight={highlights?.find((h) => h.id === hlId) ?? null} onClose={() => setHlId(null)} />
      <Sheet
        open={!!notebookOf}
        onClose={() => setNotebookOf(null)}
        size="full"
        title={notebookOf ? paperById.get(notebookOf)?.title ?? "Notebook" : ""}
      >
        {notebookOf && <NotebookEditor paperId={notebookOf} compact />}
      </Sheet>
    </div>
  );
}
