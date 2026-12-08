"use client";
import { dayKey, parseDay } from "../activity/days";
import { db } from "../db/local";
import { uuid } from "../db/ids";
import type { VaultNote } from "../types";
import { linkFirstMention, renameLinks, titleKey, uniqueTitle } from "../vault/links";
import { alive, baseRow, putRow, softDelete } from "./write";

async function liveNotes() {
  return (await db().vault_notes.toArray()).filter(alive);
}

export async function createVaultNote(title = "Untitled", content = "", day: string | null = null): Promise<VaultNote> {
  const taken = (await liveNotes()).map((n) => n.title);
  const note: VaultNote = { ...baseRow(), id: uuid(), title: uniqueTitle(title, taken), content, day, pinned: false };
  return putRow("vault_notes", note);
}

/** Open the note with this exact title, or create it (used when following a [[link]] to a page that doesn't exist yet). */
export async function getOrCreateByTitle(title: string): Promise<VaultNote> {
  const found = (await liveNotes()).find((n) => titleKey(n.title) === titleKey(title));
  return found ?? createVaultNote(title.trim());
}

export async function saveVaultContent(id: string, content: string) {
  const cur = await db().vault_notes.get(id);
  if (!cur || cur.deleted_at || cur.content === content) return;
  await putRow("vault_notes", { ...cur, content });
}

/**
 * Rename a note and update every [[link]] to it across the vault (like Obsidian).
 * Returns the title actually used (made unique if needed).
 */
export async function renameVaultNote(id: string, wanted: string): Promise<string> {
  const all = await liveNotes();
  const cur = all.find((n) => n.id === id);
  if (!cur) return wanted;
  const next = uniqueTitle(wanted.trim() || "Untitled", all.filter((n) => n.id !== id).map((n) => n.title));
  if (next === cur.title) return next;
  await putRow("vault_notes", { ...cur, title: next });
  for (const n of all) {
    if (n.id === id) continue;
    const updated = renameLinks(n.content, cur.title, next);
    if (updated !== n.content) await putRow("vault_notes", { ...n, content: updated });
  }
  return next;
}

export async function setVaultPinned(id: string, pinned: boolean) {
  const cur = await db().vault_notes.get(id);
  if (cur && !cur.deleted_at) await putRow("vault_notes", { ...cur, pinned });
}

export async function deleteVaultNote(id: string) {
  const cur = await db().vault_notes.get(id);
  if (cur && !cur.deleted_at) await softDelete("vault_notes", cur);
}

/** Link the first plain mention of `title` in a note. */
export async function linkMentionIn(noteId: string, title: string) {
  const cur = await db().vault_notes.get(noteId);
  if (!cur || cur.deleted_at) return;
  await putRow("vault_notes", { ...cur, content: linkFirstMention(cur.content, title) });
}

/** Today's daily note (titled YYYY-MM-DD, like Obsidian), created with the day's reading plan. */
export async function getOrCreateDailyNote(day = dayKey()): Promise<VaultNote> {
  const existing = (await liveNotes()).find((n) => n.day === day || n.title === day);
  if (existing) return existing;
  const d = db();
  const plan = (await d.reading_plan.where("day").equals(day).toArray()).filter(alive);
  const papers = new Map((await d.papers.toArray()).filter(alive).map((p) => [p.id, p]));
  const lines = plan
    .map((i) => {
      const title = i.paper_id ? papers.get(i.paper_id)?.title : i.title;
      if (!title) return null;
      const label = i.paper_id ? `[[${title}]]` : title;
      return `- [${i.done_at ? "x" : " "}] ${label}${i.goal ? ` — ${i.goal}` : ""}`;
    })
    .filter(Boolean);
  const heading = parseDay(day).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const content = [`# ${heading}`, "", ...(lines.length ? ["## Reading", ...lines, ""] : []), "## Thoughts", "", ""].join("\n");
  return createVaultNote(day, content, day);
}
