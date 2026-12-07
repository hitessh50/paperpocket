"use client";
import { db } from "../db/local";
import { uuid } from "../db/ids";
import type { Note, NoteType } from "../types";
import { alive, baseRow, putRow, softDelete } from "./write";

/** Plain text from note HTML (for search + previews). */
export function htmlToText(html: string): string {
  if (!html) return "";
  if (typeof document !== "undefined") {
    const el = document.createElement("div");
    el.innerHTML = html.replace(/<\/(p|h[1-6]|li|blockquote)>/gi, "</$1>\n").replace(/<br\s*\/?>/gi, "\n");
    return (el.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
  }
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export async function createNote(input: {
  paper_id: string | null;
  note_type: NoteType;
  content: string;
  page_number?: number | null;
  selected_text?: string | null;
  isHtml?: boolean;
  source?: string | null;
  highlight_id?: string | null;
}): Promise<Note> {
  const note: Note = {
    ...baseRow(),
    id: uuid(),
    paper_id: input.paper_id,
    note_type: input.note_type,
    content: input.content,
    content_text: input.isHtml ? htmlToText(input.content) : input.content.trim(),
    page_number: input.page_number ?? null,
    selected_text: input.selected_text ?? null,
    source: input.source ?? null,
    highlight_id: input.highlight_id ?? null,
  };
  return putRow("notes", note);
}

export async function updateNoteContent(id: string, content: string, isHtml: boolean) {
  const cur = await db().notes.get(id);
  if (!cur) return;
  return putRow("notes", { ...cur, content, content_text: isHtml ? htmlToText(content) : content.trim() });
}

export async function deleteNote(id: string) {
  const cur = await db().notes.get(id);
  if (cur) await softDelete("notes", cur);
}

/** The single free-flowing notebook of a paper (created lazily on first write). */
export async function getPaperNotebook(paperId: string): Promise<Note | undefined> {
  const list = await db().notes.where("[paper_id+note_type]").equals([paperId, "paper"]).toArray();
  return list.filter(alive).sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
}

export async function savePaperNotebook(paperId: string, html: string): Promise<Note> {
  const existing = await getPaperNotebook(paperId);
  if (existing) return (await updateNoteContent(existing.id, html, true))!;
  return createNote({ paper_id: paperId, note_type: "paper", content: html, isHtml: true });
}
