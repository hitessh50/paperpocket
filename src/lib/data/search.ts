"use client";
import { db } from "../db/local";
import { findRanges } from "../pdf/textmatch";
import type { Highlight, Note, Paper, VaultNote } from "../types";
import { alive } from "./write";

export interface PaperHit {
  paper: Paper;
  score: number;
  /** Which fields matched, e.g. ["title", "abstract"]. */
  fields: string[];
}
export interface PassageHit {
  paper: Paper;
  page: number;
  snippet: string;
  start: number;
  end: number;
}
export interface SearchResults {
  papers: PaperHit[];
  notes: { note: Note; paper: Paper | null }[];
  highlights: { highlight: Highlight; paper: Paper | null }[];
  passages: PassageHit[];
  vault: { note: VaultNote; snippet: string }[];
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase();

export function terms(q: string) {
  return q
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/^#/, ""))
    .filter((t) => t.length > 0);
}

const containsAll = (hay: string, ts: string[]) => ts.every((t) => hay.includes(t));

/**
 * Search the whole library on-device: titles, authors, abstracts, keywords,
 * tags, notes, highlights and the full extracted text of every paper.
 */
export async function searchAll(query: string): Promise<SearchResults> {
  const ts = terms(query);
  const empty: SearchResults = { papers: [], notes: [], highlights: [], passages: [], vault: [] };
  if (!ts.length) return empty;
  const d = db();
  const [papers, tags, ptags, notes, highlights, texts] = await Promise.all([
    d.papers.toArray(),
    d.tags.toArray(),
    d.paper_tags.toArray(),
    d.notes.toArray(),
    d.highlights.toArray(),
    d.paper_texts.toArray(),
  ]);
  const vaultNotes = (await d.vault_notes.toArray()).filter(alive);
  const live = papers.filter(alive);
  const byId = new Map(live.map((p) => [p.id, p]));
  const tagName = new Map(tags.filter(alive).map((t) => [t.id, t.name]));
  const paperTags = new Map<string, string[]>();
  ptags.filter(alive).forEach((pt) => {
    const n = tagName.get(pt.tag_id);
    if (n) paperTags.set(pt.paper_id, [...(paperTags.get(pt.paper_id) ?? []), n]);
  });

  const paperHits: PaperHit[] = [];
  for (const p of live) {
    const fields: Record<string, [string, number]> = {
      title: [norm(p.title), 10],
      authors: [norm(p.authors.join(" ")), 6],
      tags: [norm((paperTags.get(p.id) ?? []).join(" ")), 6],
      keywords: [norm(p.keywords.join(" ")), 4],
      venue: [norm(`${p.publication ?? ""} ${p.publication_date ?? ""} ${p.doi ?? ""}`), 3],
      abstract: [norm(p.abstract), 2],
    };
    const all = Object.values(fields).map(([v]) => v).join(" \u0000 ");
    if (!containsAll(all, ts)) continue;
    let score = 0;
    const matched: string[] = [];
    for (const [name, [v, w]] of Object.entries(fields)) {
      const hits = ts.filter((t) => v.includes(t)).length;
      if (hits) {
        score += hits * w;
        matched.push(name);
      }
    }
    if (norm(p.title).includes(ts.join(" "))) score += 10;
    paperHits.push({ paper: p, score, fields: matched });
  }
  paperHits.sort((a, b) => b.score - a.score);

  const noteHits = notes
    .filter((n) => alive(n) && containsAll(norm(`${n.content_text} ${n.selected_text ?? ""}`), ts))
    .filter((n) => !n.paper_id || byId.has(n.paper_id))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .map((note) => ({ note, paper: note.paper_id ? byId.get(note.paper_id) ?? null : null }));

  const hlHits = highlights
    .filter((h) => alive(h) && byId.has(h.paper_id) && containsAll(norm(`${h.selected_text} ${h.annotation ?? ""}`), ts))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((highlight) => ({ highlight, paper: byId.get(highlight.paper_id) ?? null }));

  // Full text: exact phrase, a few hits per paper.
  const passages: PassageHit[] = [];
  const phrase = query.trim();
  if (phrase.length >= 3) {
    for (const t of texts) {
      const paper = byId.get(t.paper_id);
      if (!paper || t.deleted_at) continue;
      let perPaper = 0;
      for (let i = 0; i < t.pages.length && perPaper < 3; i++) {
        const text = t.pages[i];
        const r = findRanges(text, phrase)[0];
        if (!r) continue;
        const a = Math.max(0, r[0] - 70);
        const b = Math.min(text.length, r[1] + 90);
        const pre = a > 0 ? "…" : "";
        passages.push({
          paper,
          page: i + 1,
          snippet: pre + text.slice(a, b).replace(/\s+/g, " ") + (b < text.length ? "…" : ""),
          start: pre.length + r[0] - a,
          end: pre.length + r[1] - a,
        });
        perPaper++;
      }
      if (passages.length >= 40) break;
    }
  }
  const vault = vaultNotes
    .filter((n) => containsAll(norm(`${n.title} ${n.content}`), ts))
    .sort((a, b) => Number(containsAll(norm(b.title), ts)) - Number(containsAll(norm(a.title), ts)) || b.updated_at.localeCompare(a.updated_at))
    .map((note) => {
      const body = note.content.replace(/\s+/g, " ");
      const at = norm(body).indexOf(ts[0]);
      const from = Math.max(0, at - 60);
      const snippet = at < 0 ? body.slice(0, 140) : (from ? "…" : "") + body.slice(from, from + 160) + (from + 160 < body.length ? "…" : "");
      return { note, snippet };
    });
  return { papers: paperHits, notes: noteHits, highlights: hlHits, passages, vault };
}
