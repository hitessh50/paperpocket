"use client";
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { addTagToPaper, removeTagFromPaper } from "@/lib/data/tags";
import { usePaperTags, useTags } from "@/lib/data/hooks";

export function TagEditor({ paperId, className }: { paperId: string; className?: string }) {
  const tags = usePaperTags(paperId);
  const all = useTags();
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState("");
  const have = new Set(tags?.map((t) => t.id));
  const suggestions = (all ?? [])
    .filter((t) => !have.has(t.id) && t.name.toLowerCase().includes(value.toLowerCase()))
    .slice(0, 6);

  async function add(name: string) {
    if (!name.trim()) return;
    await addTagToPaper(paperId, name);
    setValue("");
  }

  return (
    <div className={className ?? "flex flex-wrap items-center gap-2"}>
      {tags?.map((t) => (
        <span key={t.id} className="inline-flex h-7 items-center gap-1 rounded-full bg-surface-2 pr-1 pl-3 text-[13px] text-ink-2">
          #{t.name}
          <button
            onClick={() => removeTagFromPaper(paperId, t.id)}
            aria-label={`Remove tag ${t.name}`}
            className="grid h-5 w-5 place-items-center rounded-full text-ink-3 hover:bg-surface-3 hover:text-ink"
          >
            <X size={12} />
          </button>
        </span>
      ))}
      {adding ? (
        <div className="relative">
          <input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                void add(value);
              } else if (e.key === "Escape") setAdding(false);
            }}
            onBlur={() => setTimeout(() => {
              if (value.trim()) void add(value);
              setAdding(false);
            }, 150)}
            placeholder="tag name"
            className="h-7 w-36 rounded-full border border-line bg-surface px-3 text-[13px] focus:border-accent/50 focus:outline-none"
          />
          {suggestions.length > 0 && (
            <div className="absolute top-full left-0 z-20 mt-1 w-48 rounded-xl border border-line bg-surface py-1 shadow-pop">
              {suggestions.map((s) => (
                <button
                  key={s.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void add(s.name)}
                  className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-surface-2"
                >
                  #{s.name}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <button
          onClick={() => setAdding(true)}
          className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-line-strong px-3 text-[13px] text-ink-3 hover:text-ink"
        >
          <Plus size={13} /> Tag
        </button>
      )}
    </div>
  );
}
