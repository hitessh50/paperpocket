"use client";
import { db } from "../db/local";
import { uuid } from "../db/ids";
import type { Collection } from "../types";
import { alive, baseRow, putRow, softDelete } from "./write";

export async function createCollection(name: string, description?: string): Promise<Collection> {
  return putRow("collections", {
    ...baseRow(),
    id: uuid(),
    name: name.trim(),
    description: description?.trim() || null,
  });
}

export async function updateCollection(id: string, patch: Partial<Pick<Collection, "name" | "description">>) {
  const cur = await db().collections.get(id);
  if (cur) await putRow("collections", { ...cur, ...patch });
}

export async function deleteCollection(id: string) {
  const cur = await db().collections.get(id);
  if (!cur) return;
  const links = (await db().collection_papers.where("collection_id").equals(id).toArray()).filter(alive);
  for (const l of links) await softDelete("collection_papers", l);
  await softDelete("collections", cur);
}

export async function setPaperInCollection(collectionId: string, paperId: string, member: boolean) {
  const existing = await db().collection_papers.get([collectionId, paperId]);
  if (member) {
    if (existing && !existing.deleted_at) return;
    await putRow("collection_papers", {
      ...(existing ?? baseRow()),
      collection_id: collectionId,
      paper_id: paperId,
      deleted_at: null,
    });
  } else if (existing && !existing.deleted_at) {
    await softDelete("collection_papers", existing);
  }
}
