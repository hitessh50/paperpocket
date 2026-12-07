/**
 * "Ask AI" hand-off: build a prompt from the paper, open it in the user's own
 * ChatGPT or Claude (free, no API key), and remember what was asked so the
 * answer can be pasted back and saved as a clearly-labelled AI note.
 *
 * Pure functions here; browser-only helpers are at the bottom.
 */
import type { NormRect, Paper } from "../types";
import { formatAuthors } from "../format";

export type AiProvider = "chatgpt" | "claude";
export const PROVIDERS: Record<AiProvider, { name: string; url: (q: string) => string }> = {
  chatgpt: { name: "ChatGPT", url: (q) => `https://chatgpt.com/?q=${encodeURIComponent(q)}` },
  claude: { name: "Claude", url: (q) => `https://claude.ai/new?q=${encodeURIComponent(q)}` },
};

export type AskKind = "explain" | "page" | "summary" | "question";

export interface AskContext {
  paper: Pick<Paper, "title" | "authors" | "publication" | "publication_date" | "doi" | "arxiv_id" | "abstract" | "source_url">;
  kind: AskKind;
  page?: number | null;
  /** Selected passage (explain / question). */
  passage?: string | null;
  /** Extracted text of the current page (page). */
  pageText?: string | null;
  question?: string | null;
}

/** Long prompts break URLs; keep each piece of context bounded. */
export const LIMITS = { passage: 2500, pageText: 3500, abstract: 1500, question: 1000 };

const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, "")} …[truncated]` : t;
};

function paperLine(p: AskContext["paper"]) {
  const bits = [
    `"${p.title}"`,
    p.authors.length ? formatAuthors(p.authors, 3) : null,
    [p.publication, p.publication_date?.slice(0, 4)].filter(Boolean).join(", ") || null,
  ].filter(Boolean);
  const link = p.doi ? `https://doi.org/${p.doi}` : p.arxiv_id ? `https://arxiv.org/abs/${p.arxiv_id}` : p.source_url;
  return `Paper: ${bits.join(" — ")}${link ? `\nLink: ${link}` : ""}`;
}

const GROUND_RULES =
  "Base your answer on the text I give you. If something isn't stated there, say so instead of guessing, and don't invent results, numbers or citations. Refer to page numbers when you rely on the text.";

export function buildPrompt(ctx: AskContext): string {
  const { paper, kind, page } = ctx;
  const parts: string[] = [];
  const where = page ? ` (page ${page})` : "";
  if (kind === "explain") {
    parts.push(`I'm reading a research paper. Please explain this passage${where} in plain language: what it means, why it matters in the paper, and any terms I might not know.`);
    parts.push(paperLine(paper));
    parts.push(`Passage${where}:\n"""\n${clip(ctx.passage ?? "", LIMITS.passage)}\n"""`);
  } else if (kind === "page") {
    parts.push(`I'm reading a research paper. Please explain the key ideas on page ${page ?? "?"} in plain language and point out anything important or tricky.`);
    parts.push(paperLine(paper));
    parts.push(`Text of page ${page ?? "?"} (extracted from the PDF, may contain layout noise):\n"""\n${clip(ctx.pageText ?? "", LIMITS.pageText)}\n"""`);
  } else if (kind === "summary") {
    parts.push("Please summarise this research paper for me: the problem, the approach, the key findings, and the main limitations. Keep it to a short, well-structured overview.");
    parts.push(paperLine(paper));
    if (paper.abstract) parts.push(`Abstract:\n"""\n${clip(paper.abstract, LIMITS.abstract)}\n"""`);
    parts.push("If you can open the link, use the full paper; otherwise work from the abstract and say that you did.");
  } else {
    parts.push(`I'm reading a research paper and have a question: ${clip(ctx.question ?? "", LIMITS.question)}`);
    parts.push(paperLine(paper));
    if (ctx.passage) parts.push(`Relevant passage${where}:\n"""\n${clip(ctx.passage, LIMITS.passage)}\n"""`);
    else if (ctx.pageText) parts.push(`Text of page ${page}:\n"""\n${clip(ctx.pageText, LIMITS.pageText)}\n"""`);
    else if (paper.abstract) parts.push(`Abstract:\n"""\n${clip(paper.abstract, LIMITS.abstract)}\n"""`);
  }
  parts.push(GROUND_RULES);
  return parts.join("\n\n");
}

export const KIND_LABEL: Record<AskKind, string> = {
  explain: "Explain this passage",
  page: "Explain this page",
  summary: "Summarise the paper",
  question: "Ask a question",
};

/* ---------------- pending hand-off (browser) ---------------- */

export interface PendingAsk {
  paperId: string;
  /** "ChatGPT", "Claude" or "AI app" (chosen from the share sheet). */
  providerName: string;
  /** Start of the prompt we copied, to spot when the prompt is pasted back instead of the answer. */
  promptHead: string;
  kind: AskKind;
  page: number | null;
  passage: string | null;
  /** Where the passage sits on the page (from the selection), to mark it when the answer is saved. */
  rects?: NormRect[] | null;
  /** Asked about an existing highlight: attach the answer to it. */
  highlightId?: string | null;
  question: string | null;
  at: number;
}

const KEY = "pp:pendingAsk";
const MAX_AGE = 3 * 60 * 60 * 1000;
const subs = new Set<() => void>();

export function setPendingAsk(p: PendingAsk | null) {
  if (p) localStorage.setItem(KEY, JSON.stringify(p));
  else localStorage.removeItem(KEY);
  subs.forEach((s) => s());
}

export function getPendingAsk(): PendingAsk | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || "null") as PendingAsk | null;
    if (p && Date.now() - p.at < MAX_AGE) return p;
  } catch {
    /* ignore */
  }
  return null;
}

export function onPendingAskChange(fn: () => void) {
  subs.add(fn);
  return () => subs.delete(fn);
}
