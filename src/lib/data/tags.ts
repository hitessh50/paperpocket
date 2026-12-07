"use client";
import { db } from "../db/local";
import { uuid } from "../db/ids";
import type { Tag } from "../types";
import { alive, baseRow, putRow, softDelete } from "./write";

export async function getOrCreateTag(name: string): Promise<Tag> {
  const clean = name.trim().replace(/^#/, "").replace(/\s+/g, " ");
  if (!clean) throw new Error("Tag name is empty");
  const all = (await db().tags.toArray()).filter(alive);
  const found = all.find((t) => t.name.toLowerCase() === clean.toLowerCase());
  if (found) return found;
  return putRow("tags", { ...baseRow(), id: uuid(), name: clean, color: null });
}

export async function addTagToPaper(paperId: string, tagName: string) {
  const tag = await getOrCreateTag(tagName);
  const existing = await db().paper_tags.get([paperId, tag.id]);
  if (existing && !existing.deleted_at) return tag;
  await putRow("paper_tags", { ...(existing ?? baseRow()), paper_id: paperId, tag_id: tag.id, deleted_at: null });
  return tag;
}

export async function removeTagFromPaper(paperId: string, tagId: string) {
  const existing = await db().paper_tags.get([paperId, tagId]);
  if (existing && !existing.deleted_at) await softDelete("paper_tags", existing);
}

export async function renameTag(id: string, name: string) {
  const cur = await db().tags.get(id);
  if (cur && name.trim()) await putRow("tags", { ...cur, name: name.trim() });
}

export async function deleteTag(id: string) {
  const cur = await db().tags.get(id);
  if (!cur) return;
  const links = (await db().paper_tags.where("tag_id").equals(id).toArray()).filter(alive);
  for (const l of links) await softDelete("paper_tags", l);
  await softDelete("tags", cur);
}
