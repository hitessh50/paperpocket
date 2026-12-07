"use client";
import Link from "next/link";
import { useState } from "react";
import { Sparkles } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db/local";
import { alive } from "@/lib/data/write";
import { relativeDate } from "@/lib/format";
import { deleteHighlight, updateHighlight } from "@/lib/data/highlights";
import { routes } from "@/lib/nav";
import { HIGHLIGHT_COLORS, type Highlight } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { toast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

export const hlBorder: Record<string, string> = {
  yellow: "border-yellow-400",
  green: "border-green-400",
  blue: "border-blue-400",
  pink: "border-pink-400",
};

export const hlSwatch: Record<string, string> = {
  yellow: "bg-[var(--hl-yellow)]",
  green: "bg-[var(--hl-green)]",
  blue: "bg-[var(--hl-blue)]",
  pink: "bg-[var(--hl-pink)]",
};

/** View / annotate / recolour / delete a highlight. */
interface Props {
  highlight: Highlight | null;
  onClose: () => void;
  showGoTo?: boolean;
  autoFocusNote?: boolean;
  /** Offer "Ask AI" about this passage (answers attach to this highlight). */
  onAskAi?: (h: Highlight) => void;
}

export function HighlightSheet(props: Props) {
  if (!props.highlight) return null;
  // Keyed by id: the draft resets only when a different highlight opens.
  return <HighlightSheetBody key={props.highlight.id} {...props} highlight={props.highlight} />;
}

function HighlightSheetBody({
  highlight,
  onClose,
  showGoTo = true,
  autoFocusNote = false,
  onAskAi,
}: Props & { highlight: Highlight }) {
  const [note, setNote] = useState(highlight.annotation ?? "");
  // AI answers saved for this passage.
  const answers = useLiveQuery(
    async () =>
      (await db().notes.where("paper_id").equals(highlight.paper_id).toArray())
        .filter((n) => alive(n) && n.note_type === "ai" && n.highlight_id === highlight.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [highlight.id, highlight.paper_id],
  );

  async function close() {
    if ((note.trim() || null) !== (highlight.annotation ?? null)) {
      await updateHighlight(highlight.id, { annotation: note });
      toast("Note saved");
    }
    onClose();
  }

  return (
    <Sheet
      open
      onClose={close}
      title={answers?.length ? `Passage · page ${highlight.page_number}` : `Highlight · page ${highlight.page_number}`}
      footer={
        <div className="flex items-center gap-2">
          <Button
            variant="danger"
            onClick={async () => {
              await deleteHighlight(highlight.id);
              toast("Highlight removed");
              onClose();
            }}
          >
            Remove
          </Button>
          {showGoTo && (
            <Link
              href={routes.read(highlight.paper_id, { page: highlight.page_number, hl: highlight.id })}
              className="ml-auto inline-flex h-10 items-center rounded-xl px-4 text-sm font-medium text-ink-2 hover:bg-surface-2"
            >
              Go to passage
            </Link>
          )}
          <Button variant="primary" className={showGoTo ? "" : "ml-auto"} onClick={close}>
            Done
          </Button>
        </div>
      }
    >
      <blockquote className={cn("rounded-r-lg border-l-4 py-2 pr-3 pl-4 font-serif text-[17px] leading-relaxed", hlBorder[highlight.color])}>
        {highlight.selected_text}
      </blockquote>
      {answers?.map((a) => (
        <section
          key={a.id}
          className="mt-4 rounded-2xl border border-dashed border-accent/40 bg-accent-soft/30 p-4"
          aria-label={`AI answer from ${a.source ?? "AI"}`}
        >
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium tracking-[0.06em] text-accent uppercase">
            <Sparkles size={12} /> {a.source ?? "AI"} explained · {relativeDate(a.created_at)}
          </p>
          <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap text-ink">{a.content_text}</p>
          <p className="mt-2 text-[11px] text-ink-3">AI-generated. Check it against the paper.</p>
        </section>
      ))}
      {onAskAi && (
        <Button variant="secondary" className="mt-4" onClick={() => onAskAi(highlight)}>
          <Sparkles size={15} className="text-accent" /> {answers?.length ? "Ask AI again" : "Ask AI about this passage"}
        </Button>
      )}
      <div className="mt-4 flex gap-2">
        {HIGHLIGHT_COLORS.map((c) => (
          <button
            key={c}
            aria-label={`Colour ${c}`}
            onClick={() => updateHighlight(highlight.id, { color: c })}
            className={cn(
              "h-7 w-7 rounded-full border-2",
              hlSwatch[c],
              highlight.color === c ? "border-ink" : "border-transparent",
            )}
          />
        ))}
      </div>
      <Textarea
        autoFocus={autoFocusNote}
        rows={4}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Add your thought about this passage…"
        className="mt-4 font-serif text-[16px]"
      />
    </Sheet>
  );
}
