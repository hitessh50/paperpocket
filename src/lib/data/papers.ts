"use client";
import { CLOUD_ENABLED } from "../config";
import { currentUserId, db } from "../db/local";
import { nowIso, uuid } from "../db/ids";
import { normalizeTitle } from "../metadata/normalize";
import type { Paper, ReadingStatus } from "../types";
import { cachePdf } from "./files";
import { alive, baseRow, emitChange, enqueue, putRow, softDelete } from "./write";

export type NewPaperInput = Partial<
  Pick<
    Paper,
    | "title"
    | "authors"
    | "abstract"
    | "publication"
    | "publication_date"
    | "doi"
    | "arxiv_id"
    | "keywords"
    | "source_url"
    | "pdf_url"
    | "metadata_source"
    | "reading_status"
  >
>;

export function storagePathFor(userId: string, paperId: string) {
  return `${userId}/${paperId}.pdf`;
}

export async function createPaper(
  input: NewPaperInput,
  file?: { blob: Blob; hash: string; pageCount?: number | null },
): Promise<Paper> {
  const id = uuid();
  const paper: Paper = {
    ...baseRow(),
    id,
    title: input.title?.trim() || "Untitled paper",
    authors: (input.authors ?? []).map((a) => a.trim()).filter(Boolean),
    abstract: input.abstract?.trim() || null,
    publication: input.publication?.trim() || null,
    publication_date: input.publication_date?.trim() || null,
    doi: input.doi?.trim().toLowerCase() || null,
    arxiv_id: input.arxiv_id?.trim() || null,
    keywords: (input.keywords ?? []).map((k) => k.trim()).filter(Boolean),
    source_url: input.source_url?.trim() || null,
    pdf_url: input.pdf_url?.trim() || null,
    pdf_storage_path: file ? storagePathFor(currentUserId(), id) : null,
    file_hash: file?.hash ?? null,
    file_size: file?.blob.size ?? null,
    page_count: file?.pageCount ?? null,
    metadata_source: input.metadata_source ?? null,
    reading_status: input.reading_status ?? "queue",
    last_read_page: 1,
    last_read_offset: 0,
    reading_progress: 0,
    last_opened_at: null,
    completed_at: null,
    is_favorite: false,
  };
  if (file) {
    await cachePdf(id, file.blob);
    if (CLOUD_ENABLED) await enqueue({ id: `upload:${id}`, kind: "upload", key: id });
  }
  await putRow("papers", paper);
  return paper;
}

export async function updatePaper(id: string, patch: Partial<Paper>) {
  const cur = await db().papers.get(id);
  if (!cur) throw new Error("Paper not found");
  return putRow("papers", { ...cur, ...patch, id });
}

/** Attach a PDF to a paper that was added without one. */
export async function attachPdf(id: string, file: { blob: Blob; hash: string; pageCount?: number | null }) {
  await cachePdf(id, file.blob);
  if (CLOUD_ENABLED) await enqueue({ id: `upload:${id}`, kind: "upload", key: id });
  return updatePaper(id, {
    pdf_storage_path: storagePathFor(currentUserId(), id),
    file_hash: file.hash,
    file_size: file.blob.size,
    page_count: file.pageCount ?? null,
  });
}

export async function setStatus(id: string, status: ReadingStatus) {
  const cur = await db().papers.get(id);
  if (!cur) return;
  return putRow("papers", {
    ...cur,
    reading_status: status,
    completed_at: status === "completed" ? cur.completed_at ?? nowIso() : null,
    reading_progress: status === "completed" ? 1 : cur.reading_progress,
  });
}

export async function toggleFavorite(id: string) {
  const cur = await db().papers.get(id);
  if (cur) await putRow("papers", { ...cur, is_favorite: !cur.is_favorite });
}

/** Opening a paper moves it into "Reading" (unless finished) and stamps last_opened_at. */
export async function markOpened(id: string) {
  const cur = await db().papers.get(id);
  if (!cur) return;
  await putRow("papers", {
    ...cur,
    last_opened_at: nowIso(),
    reading_status: cur.reading_status === "queue" ? "reading" : cur.reading_status,
  });
}

export async function saveProgress(id: string, page: number, offset: number, pageCount: number) {
  const cur = await db().papers.get(id);
  if (!cur) return;
  const progress = pageCount > 0 ? Math.min(1, (page - 1 + offset) / pageCount) : 0;
  if (
    cur.last_read_page === page &&
    Math.abs(cur.last_read_offset - offset) < 0.02 &&
    cur.page_count === pageCount
  )
    return;
  await putRow("papers", {
    ...cur,
    last_read_page: page,
    last_read_offset: Math.round(offset * 1000) / 1000,
    reading_progress:
      cur.reading_status === "completed" ? 1 : Math.round(Math.max(0, progress) * 1000) / 1000,
    page_count: pageCount || cur.page_count,
  });
}

export async function deletePaper(id: string) {
  const d = db();
  const paper = await d.papers.get(id);
  if (!paper) return;
  const [notes, highlights, bookmarks, ptags, cps, text] = await Promise.all([
    d.notes.where("paper_id").equals(id).toArray(),
    d.highlights.where("paper_id").equals(id).toArray(),
    d.bookmarks.where("paper_id").equals(id).toArray(),
    d.paper_tags.where("paper_id").equals(id).toArray(),
    d.collection_papers.where("paper_id").equals(id).toArray(),
    d.paper_texts.get(id),
  ]);
  const plan = await d.reading_plan.where("paper_id").equals(id).toArray();
  for (const p of plan.filter(alive)) await softDelete("reading_plan", p);
  const ink = await d.ink_pages.where("paper_id").equals(id).toArray();
  for (const p of ink.filter(alive)) await softDelete("ink_pages", { ...p, strokes: [] });
  for (const n of notes.filter(alive)) await softDelete("notes", n);
  for (const h of highlights.filter(alive)) await softDelete("highlights", h);
  for (const b of bookmarks.filter(alive)) await softDelete("bookmarks", b);
  for (const t of ptags.filter(alive)) await softDelete("paper_tags", t);
  for (const c of cps.filter(alive)) await softDelete("collection_papers", c);
  if (text && !text.deleted_at) await softDelete("paper_texts", { ...text, pages: [] });
  await softDelete("papers", paper);
  await d.files.delete(id);
  await d.thumbs.delete(id);
  await d.outbox.delete(`upload:${id}`);
  if (CLOUD_ENABLED && paper.pdf_storage_path) {
    await enqueue({ id: `remove:${paper.pdf_storage_path}`, kind: "remove-file", path: paper.pdf_storage_path });
  }
  emitChange();
}

/** Papers that look like the same work: same DOI, arXiv id, file bytes or title. */
export async function findDuplicates(q: {
  doi?: string | null;
  arxiv_id?: string | null;
  file_hash?: string | null;
  title?: string | null;
}): Promise<Paper[]> {
  const d = db();
  const found = new Map<string, Paper>();
  const add = (ps: Paper[]) => ps.filter(alive).forEach((p) => found.set(p.id, p));
  if (q.doi) add(await d.papers.where("doi").equals(q.doi.toLowerCase()).toArray());
  if (q.arxiv_id) add(await d.papers.where("arxiv_id").equals(q.arxiv_id).toArray());
  if (q.file_hash) add(await d.papers.where("file_hash").equals(q.file_hash).toArray());
  const nt = normalizeTitle(q.title);
  if (nt.length > 12) add(await d.papers.filter((p) => normalizeTitle(p.title) === nt).toArray());
  return [...found.values()];
}
