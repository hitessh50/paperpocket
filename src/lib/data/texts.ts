"use client";
import { db } from "../db/local";
import type { PaperText } from "../types";
import { baseRow, putRow } from "./write";

export async function getPaperText(paperId: string): Promise<PaperText | undefined> {
  const t = await db().paper_texts.get(paperId);
  return t && !t.deleted_at && t.pages.length ? t : undefined;
}

export async function savePaperText(paperId: string, pages: string[]) {
  const existing = await db().paper_texts.get(paperId);
  return putRow("paper_texts", {
    ...(existing ?? baseRow()),
    paper_id: paperId,
    pages,
    page_count: pages.length,
    deleted_at: null,
  });
}
