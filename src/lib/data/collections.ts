"use client";
import { db } from "../db/local";
import { uuid } from "../db/ids";
import type { Collection } from "../types";
import { alive, baseRow, putRow, softDelete } from "./write";

/* Folders are stored as "collections" (the database name); a paper can be in several. */

export async function createCollection(name: string, description?: string, parentId?: string | null): Promise<Collection> {
  return putRow("collections", {
    ...baseRow(),
    id: uuid(),
    name: name.trim(),
    description: description?.trim() || null,
    parent_id: parentId ?? null,
  });
}

export async function updateCollection(id: string, patch: Partial<Pick<Collection, "name" | "description">>) {
  const cur = await db().collections.get(id);
  if (cur) await putRow("collections", { ...cur, ...patch });
}

/** Ids of a folder and everything nested inside it. */
export function folderAndDescendants(all: Pick<Collection, "id" | "parent_id">[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of all) {
      if (c.parent_id && out.has(c.parent_id) && !out.has(c.id)) {
        out.add(c.id);
        grew = true;
      }
    }
  }
  return out;
}

/** Ancestors from the top level down to (and including) the folder. */
export function folderPath<T extends Pick<Collection, "id" | "parent_id">>(all: T[], id: string): T[] {
  const byId = new Map(all.map((c) => [c.id, c]));
  const path: T[] = [];
  const seen = new Set<string>();
  let cur = byId.get(id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    path.unshift(cur);
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
  }
  return path;
}

/** Move a folder under another (or to the top level with null). Refuses to move a folder into itself. */
export async function moveCollection(id: string, parentId: string | null) {
  const all = (await db().collections.toArray()).filter(alive);
  if (parentId && folderAndDescendants(all, id).has(parentId)) {
    throw new Error("A folder can't go inside itself.");
  }
  const cur = all.find((c) => c.id === id);
  if (cur && (cur.parent_id ?? null) !== parentId) await putRow("collections", { ...cur, parent_id: parentId });
}

/** Delete a folder. Papers stay in the library; subfolders move up one level. */
export async function deleteCollection(id: string) {
  const cur = await db().collections.get(id);
  if (!cur) return;
  const children = (await db().collections.toArray()).filter((c) => alive(c) && c.parent_id === id);
  for (const ch of children) await putRow("collections", { ...ch, parent_id: cur.parent_id ?? null });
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
