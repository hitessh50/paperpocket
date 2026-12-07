"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ClipboardPaste, Sparkles, X } from "lucide-react";
import { createNote } from "@/lib/data/notes";
import { createHighlight } from "@/lib/data/highlights";
import { db } from "@/lib/db/local";
import { getPendingAsk, onPendingAskChange, setPendingAsk, type PendingAsk } from "@/lib/ai/handoff";
import { routes } from "@/lib/nav";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { toast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

function usePendingAsk(): PendingAsk | null {
  const raw = useSyncExternalStore(
    onPendingAskChange,
    () => JSON.stringify(getPendingAsk()),
    () => "null",
  );
  return JSON.parse(raw) as PendingAsk | null;
}

/**
 * After a hand-off to ChatGPT/Claude, invites the reader to paste the answer
 * back so it's kept with the paper (clearly marked as AI-generated).
 */
export function AiReturnBanner() {
  const pending = usePendingAsk();
  const path = usePathname();
  // Show once the user has actually gone to the assistant, or if the app was
  // reopened (e.g. Android reloaded it) while an answer was pending.
  const [left, setLeft] = useState(() => getPendingAsk() !== null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // Hidden (phone switched apps / tab changed) or blurred (assistant opened in another window).
    const onVis = () => document.visibilityState === "hidden" && setLeft(true);
    const onBlur = () => getPendingAsk() && setLeft(true);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  if (!pending || !left) return null;
  const inReader = path.startsWith("/read");

  return (
    <>
      <div
        className={cn(
          "animate-fade-up fixed inset-x-3 z-40 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-surface p-3 shadow-pop",
          inReader
            ? "bottom-[calc(5.5rem+env(safe-area-inset-bottom))]"
            : "bottom-[calc(5.25rem+env(safe-area-inset-bottom))] md:bottom-6",
        )}
        role="status"
      >
        <Sparkles size={18} className="shrink-0 text-accent" />
        <p className="flex-1 text-[13px] leading-snug text-ink">
          Back from {pending.providerName}? Save the answer with your paper.
        </p>
        <Button size="sm" variant="primary" onClick={() => setOpen(true)}>
          Save
        </Button>
        <button
          aria-label="Dismiss"
          onClick={() => setPendingAsk(null)}
          className="grid h-8 w-8 place-items-center rounded-full text-ink-3 hover:bg-surface-2"
        >
          <X size={16} />
        </button>
      </div>
      {open && <SaveAnswerSheet pending={pending} onClose={() => setOpen(false)} />}
    </>
  );
}

function SaveAnswerSheet({ pending, onClose }: { pending: PendingAsk; onClose: () => void }) {
  const [text, setText] = useState("");
  const [warn, setWarn] = useState<string | null>(null);
  const canReadClipboard = typeof navigator !== "undefined" && !!navigator.clipboard?.readText;

  function check(t: string) {
    setText(t);
    setWarn(
      pending.promptHead && t.trim().startsWith(pending.promptHead.slice(0, 40))
        ? "That looks like the question we sent, not the answer. Copy the reply in the assistant, then paste again."
        : null,
    );
  }

  async function save() {
    if (!text.trim() || warn) return;
    const body = pending.question ? `Q: ${pending.question}\n\n${text.trim()}` : text.trim();
    // Mark the passage in the paper so the answer can be opened from it later.
    let highlightId: string | null = null;
    if (pending.highlightId) {
      const h = await db().highlights.get(pending.highlightId);
      if (h && !h.deleted_at) highlightId = h.id;
    }
    if (!highlightId && pending.passage && pending.page) {
      const h = await createHighlight({
        paper_id: pending.paperId,
        page_number: pending.page,
        selected_text: pending.passage,
        rects: pending.rects ?? [],
        color: "blue",
      });
      highlightId = h.id;
    }
    await createNote({
      highlight_id: highlightId,
      paper_id: pending.paperId,
      note_type: "ai",
      content: body,
      page_number: pending.page,
      selected_text: pending.passage,
      source: pending.providerName,
    });
    setPendingAsk(null);
    toast(highlightId ? "Answer saved. Tap the ✦ passage to see it again" : "AI answer saved with the paper");
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`Answer from ${pending.providerName}`}
      footer={
        <div className="flex items-center gap-2">
          <Link href={routes.paper(pending.paperId)} onClick={onClose} className="text-[13px] text-ink-3 hover:text-ink">
            Open paper
          </Link>
          <Button variant="primary" className="ml-auto" disabled={!text.trim() || !!warn} onClick={save}>
            Save answer
          </Button>
        </div>
      }
    >
      {canReadClipboard && (
        <Button
          variant="subtle"
          className="mb-3 w-full"
          onClick={async () => {
            try {
              check(await navigator.clipboard.readText());
            } catch {
              toast("Couldn't read the clipboard. Long-press the box below and choose Paste.", { tone: "error" });
            }
          }}
        >
          <ClipboardPaste size={16} /> Paste from clipboard
        </Button>
      )}
      <Textarea
        rows={9}
        value={text}
        onChange={(e) => check(e.target.value)}
        placeholder="Paste the answer here"
        className="font-serif text-[16px]"
      />
      {warn && <p className="mt-2 text-sm text-danger">{warn}</p>}
      <p className="mt-3 text-[12px] leading-relaxed text-ink-3">
        Saved as an AI answer{pending.page ? ` for page ${pending.page}` : ""}, kept apart from your own notes. AI can be
        wrong, so check it against the paper.
      </p>
    </Sheet>
  );
}
