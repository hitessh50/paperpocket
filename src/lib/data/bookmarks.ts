"use client";
import { db } from "../db/local";
import { uuid } from "../db/ids";
import { alive, baseRow, putRow, softDelete } from "./write";

/** Add or remove a bookmark for a page. Returns true when the page is now bookmarked. */
export async function toggleBookmark(paperId: string, page: number): Promise<boolean> {
  const existing = (await db().bookmarks.where("paper_id").equals(paperId).toArray()).filter(
    (b) => alive(b) && b.page_number === page,
  );
  if (existing.length) {
    for (const b of existing) await softDelete("bookmarks", b);
    return false;
  }
  await putRow("bookmarks", { ...baseRow(), id: uuid(), paper_id: paperId, page_number: page, label: null });
  return true;
}

export async function deleteBookmark(id: string) {
  const cur = await db().bookmarks.get(id);
  if (cur) await softDelete("bookmarks", cur);
}
