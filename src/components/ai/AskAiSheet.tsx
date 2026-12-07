"use client";
import { useEffect, useMemo, useState } from "react";
import { Copy, ExternalLink, Share2, Sparkles } from "lucide-react";
import { getPaperText } from "@/lib/data/texts";
import {
  KIND_LABEL,
  PROVIDERS,
  buildPrompt,
  setPendingAsk,
  type AiProvider,
  type AskKind,
} from "@/lib/ai/handoff";
import type { NormRect, Paper } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { Chip } from "@/components/ui/misc";
import { toast } from "@/components/ui/Toast";

interface Props {
  open: boolean;
  onClose: () => void;
  paper: Paper;
  page?: number | null;
  passage?: string | null;
  /** Position of the selected passage, so it can be marked when the answer is saved. */
  rects?: NormRect[] | null;
  /** Asking about an existing highlight: the answer attaches to it. */
  highlightId?: string | null;
}

/** Prepare a prompt and hand it to the user's own ChatGPT / Claude. */
export function AskAiSheet(props: Props) {
  if (!props.open) return null;
  return <AskAiBody {...props} />;
}

function AskAiBody({ onClose, paper, page = null, passage = null, rects = null, highlightId = null }: Props) {
  const [kind, setKind] = useState<AskKind>(passage ? "explain" : page ? "page" : "summary");
  const [question, setQuestion] = useState("");
  const [pageText, setPageText] = useState<string | null>(null);

  useEffect(() => {
    if (!page) return;
    let alive = true;
    void getPaperText(paper.id).then((t) => alive && setPageText(t?.pages[page - 1] ?? null));
    return () => {
      alive = false;
    };
  }, [paper.id, page]);

  const kinds: AskKind[] = [
    ...(passage ? (["explain"] as const) : []),
    ...(page && pageText ? (["page"] as const) : []),
    "summary",
    "question",
  ];
  const prompt = useMemo(
    () => buildPrompt({ paper, kind, page, passage, pageText, question }),
    [paper, kind, page, passage, pageText, question],
  );
  const ready = kind !== "question" || question.trim().length > 2;

  function remember(providerName: string) {
    const aboutPassage = kind === "explain" || (kind === "question" && !!passage);
    setPendingAsk({
      rects: aboutPassage ? rects : null,
      highlightId: aboutPassage ? highlightId : null,
      paperId: paper.id,
      providerName,
      promptHead: prompt.slice(0, 80),
      kind,
      page: page ?? null,
      passage: kind === "explain" || (kind === "question" && passage) ? passage : null,
      question: kind === "question" ? question.trim() : null,
      at: Date.now(),
    });
  }

  function open(provider: AiProvider) {
    // Copy first (while the page still has focus) so the prompt can be pasted
    // if the assistant's app doesn't pick up the pre-filled text.
    void navigator.clipboard?.writeText(prompt).catch(() => {});
    remember(PROVIDERS[provider].name);
    window.open(PROVIDERS[provider].url(prompt), "_blank", "noopener,noreferrer");
    onClose();
  }

  async function share() {
    try {
      remember("AI app");
      await navigator.share({ text: prompt });
      onClose();
    } catch {
      /* user cancelled */
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Sparkles size={18} className="text-accent" /> Ask AI
        </span>
      }
      size="lg"
      footer={
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Button variant="primary" disabled={!ready} onClick={() => open("chatgpt")}>
              ChatGPT <ExternalLink size={14} />
            </Button>
            <Button variant="primary" disabled={!ready} onClick={() => open("claude")}>
              Claude <ExternalLink size={14} />
            </Button>
          </div>
          <div className="flex gap-2">
            {typeof navigator !== "undefined" && "share" in navigator && (
              <Button variant="ghost" size="sm" disabled={!ready} onClick={share}>
                <Share2 size={14} /> Other app…
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={!ready}
              className="ml-auto"
              onClick={async () => {
                await navigator.clipboard?.writeText(prompt).catch(() => {});
                remember("AI");
                toast("Prompt copied");
              }}
            >
              <Copy size={14} /> Copy prompt
            </Button>
          </div>
        </div>
      }
    >
      <p className="mb-4 text-sm leading-relaxed text-ink-2">
        Opens your own ChatGPT or Claude with this question ready (free, uses your account). Copy the answer there,
        then come back: {""}
        <span className="text-ink">you&apos;ll be offered to save it here</span>.
        {passage && " The passage gets a ✦ mark you can tap later to see the answer."}
      </p>
      <div className="mb-4 flex flex-wrap gap-2">
        {kinds.map((k) => (
          <Chip key={k} active={kind === k} onClick={() => setKind(k)}>
            {KIND_LABEL[k]}
          </Chip>
        ))}
      </div>
      {kind === "question" && (
        <Textarea
          autoFocus
          rows={3}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={passage ? "What do you want to know about this passage?" : "What do you want to know about this paper?"}
          className="mb-4"
        />
      )}
      <details className="rounded-xl bg-surface-2 px-4 py-3 text-[13px]">
        <summary className="cursor-pointer text-ink-2">Preview what will be sent</summary>
        <pre className="mt-3 max-h-60 overflow-auto font-sans text-[12.5px] leading-relaxed whitespace-pre-wrap text-ink-2">
          {prompt}
        </pre>
      </details>
    </Sheet>
  );
}
