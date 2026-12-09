"use client";
import { db } from "../db/local";
import { uuid } from "../db/ids";
import { mergeStrokes } from "../ink/geometry";
import type { InkPage, InkStroke } from "../types";
import { alive, baseRow, putRow, softDelete } from "./write";

/** All ink on a paper, by page number. */
export async function loadInk(paperId: string): Promise<Map<number, InkStroke[]>> {
  const rows = (await db().ink_pages.where("paper_id").equals(paperId).toArray()).filter(alive);
  const byPage = new Map<number, InkStroke[][]>();
  for (const r of rows.sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    byPage.set(r.page_number, [...(byPage.get(r.page_number) ?? []), r.strokes ?? []]);
  }
  return new Map([...byPage].map(([p, lists]) => [p, mergeStrokes(lists)]));
}

/** Replace the ink on one page. */
export async function saveInkPage(paperId: string, page: number, strokes: InkStroke[]): Promise<void> {
  const rows = (await db().ink_pages.where("[paper_id+page_number]").equals([paperId, page]).toArray())
    .filter(alive)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const [first, ...extra] = rows;
  if (first) await putRow<InkPage>("ink_pages", { ...first, strokes });
  else if (strokes.length) {
    await putRow<InkPage>("ink_pages", { ...baseRow(), id: uuid(), paper_id: paperId, page_number: page, strokes });
  }
  // Duplicates from another device were merged into `strokes`; retire them.
  for (const r of extra) await softDelete("ink_pages", { ...r, strokes: [] });
}

