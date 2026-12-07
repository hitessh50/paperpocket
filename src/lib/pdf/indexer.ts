"use client";
import { getPaperText, savePaperText } from "../data/texts";
import { getPdfBlob } from "../data/files";
import { updatePaper } from "../data/papers";
import { db } from "../db/local";
import { closePdf, extractPages, openPdf } from "./pdfjs";

const inflight = new Map<string, Promise<string[] | null>>();

/**
 * Make sure a paper's text has been extracted (for search + reflow mode).
 * Safe to call repeatedly; concurrent calls share one extraction.
 */
export function ensurePaperText(paperId: string, blob?: Blob): Promise<string[] | null> {
  const existing = inflight.get(paperId);
  if (existing) return existing;
  const job = (async () => {
    const have = await getPaperText(paperId);
    if (have) return have.pages;
    const paper = await db().papers.get(paperId);
    if (!paper || paper.deleted_at) return null;
    const data = blob ?? (await getPdfBlob(paper).catch(() => null));
    if (!data) return null;
    const doc = await openPdf(data);
    try {
      const pages = await extractPages(doc);
      await savePaperText(paperId, pages);
      if (!paper.page_count) await updatePaper(paperId, { page_count: pages.length });
      return pages;
    } finally {
      void closePdf(doc);
    }
  })()
    .catch((e) => {
      console.warn("Text extraction failed", e);
      return null;
    })
    .finally(() => inflight.delete(paperId));
  inflight.set(paperId, job);
  return job;
}
