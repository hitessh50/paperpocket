"use client";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { apa, bibtex, type CiteInput } from "@/lib/cite";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { toast } from "@/components/ui/Toast";

/** Copy a ready-made reference (APA or BibTeX) for the paper. */
export function CiteSheet({ paper, open, onClose }: { paper: CiteInput; open: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const items = [
    { id: "apa", label: "APA", text: apa(paper), mono: false },
    { id: "bibtex", label: "BibTeX", text: bibtex(paper), mono: true },
  ];
  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? null : c)), 1600);
    } catch {
      toast("Couldn't copy. Long-press the text to copy it.", { tone: "error" });
    }
  };
  const missing = [!paper.authors.length && "authors", !paper.publication_date && "year"].filter(Boolean);
  return (
    <Sheet open={open} onClose={onClose} title="Cite this paper">
      <div className="space-y-4">
        {items.map((it) => (
          <div key={it.id}>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-[12px] font-semibold tracking-[0.1em] text-ink-3 uppercase">{it.label}</p>
              <Button size="sm" variant="ghost" onClick={() => void copy(it.id, it.text)}>
                {copied === it.id ? <Check size={14} /> : <Copy size={14} />} {copied === it.id ? "Copied" : "Copy"}
              </Button>
            </div>
            <pre
              data-testid={`cite-${it.id}`}
              className={
                "rounded-xl border border-line bg-surface-2 p-3 text-[13px] leading-relaxed whitespace-pre-wrap text-ink select-all " +
                (it.mono ? "font-mono text-[12px]" : "font-serif")
              }
            >
              {it.text}
            </pre>
          </div>
        ))}
        {missing.length > 0 && (
          <p className="text-[12px] text-ink-3">
            No {missing.join(" or ")} in this paper&apos;s details, so they&apos;re left out. Add them with ⋯ → Edit details.
          </p>
        )}
      </div>
    </Sheet>
  );
}
