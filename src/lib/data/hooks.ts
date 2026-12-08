"use client";
/**
 * Reactive queries over the on-device database. Components re-render
 * automatically when the underlying rows change (local edits or sync pulls).
 */
import { requestThumb } from "../pdf/thumbs";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/local";
import type { Bookmark, Collection, Highlight, Note, Paper, PlanItem, Tag } from "../types";
import { alive } from "./write";
import { dayKey } from "../activity/days";

const byDesc = <T,>(key: (x: T) => string | null | undefined) => (a: T, b: T) =>
  (key(b) ?? "").localeCompare(key(a) ?? "");

export function usePapers(): Paper[] | undefined {
  return useLiveQuery(async () => (await db().papers.toArray()).filter(alive).sort(byDesc((p) => p.created_at)), []);
}

export function usePaper(id: string | null | undefined): Paper | null | undefined {
  return useLiveQuery(async () => {
    if (!id) return null;
    const p = await db().papers.get(id);
    return alive(p) ? p : null;
  }, [id]);
}

export function useTags(): Tag[] | undefined {
  return useLiveQuery(
    async () => (await db().tags.toArray()).filter(alive).sort((a, b) => a.name.localeCompare(b.name)),
    [],
  );
}

/** paperId → tagIds */
export function usePaperTagMap(): Map<string, string[]> | undefined {
  return useLiveQuery(async () => {
    const map = new Map<string, string[]>();
    (await db().paper_tags.toArray()).filter(alive).forEach((pt) => {
      map.set(pt.paper_id, [...(map.get(pt.paper_id) ?? []), pt.tag_id]);
    });
    return map;
  }, []);
}

export function usePaperTags(paperId: string): Tag[] | undefined {
  return useLiveQuery(async () => {
    const links = (await db().paper_tags.where("paper_id").equals(paperId).toArray()).filter(alive);
    const tags = await db().tags.bulkGet(links.map((l) => l.tag_id));
    return tags.filter(alive).sort((a, b) => a.name.localeCompare(b.name)) as Tag[];
  }, [paperId]);
}

export function useCollections(): (Collection & { count: number })[] | undefined {
  return useLiveQuery(async () => {
    const [cols, links, papers] = await Promise.all([
      db().collections.toArray(),
      db().collection_papers.toArray(),
      db().papers.toArray(),
    ]);
    const live = new Set(papers.filter(alive).map((p) => p.id));
    const counts = new Map<string, number>();
    links
      .filter((l) => alive(l) && live.has(l.paper_id))
      .forEach((l) => counts.set(l.collection_id, (counts.get(l.collection_id) ?? 0) + 1));
    return cols
      .filter(alive)
      .map((c) => ({ ...c, count: counts.get(c.id) ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, []);
}

/** collectionId → paperIds */
export function useCollectionMap(): Map<string, Set<string>> | undefined {
  return useLiveQuery(async () => {
    const map = new Map<string, Set<string>>();
    (await db().collection_papers.toArray()).filter(alive).forEach((l) => {
      if (!map.has(l.collection_id)) map.set(l.collection_id, new Set());
      map.get(l.collection_id)!.add(l.paper_id);
    });
    return map;
  }, []);
}

export function usePaperCollectionIds(paperId: string): Set<string> | undefined {
  return useLiveQuery(async () => {
    const links = (await db().collection_papers.where("paper_id").equals(paperId).toArray()).filter(alive);
    return new Set(links.map((l) => l.collection_id));
  }, [paperId]);
}

export function useNotesForPaper(paperId: string): Note[] | undefined {
  return useLiveQuery(
    async () =>
      (await db().notes.where("paper_id").equals(paperId).toArray())
        .filter(alive)
        .sort(byDesc((n) => n.created_at)),
    [paperId],
  );
}

export function useHighlights(paperId: string): Highlight[] | undefined {
  return useLiveQuery(
    async () =>
      (await db().highlights.where("paper_id").equals(paperId).toArray())
        .filter(alive)
        .sort((a, b) => a.page_number - b.page_number || a.created_at.localeCompare(b.created_at)),
    [paperId],
  );
}

export function useBookmarks(paperId: string): Bookmark[] | undefined {
  return useLiveQuery(
    async () =>
      (await db().bookmarks.where("paper_id").equals(paperId).toArray())
        .filter(alive)
        .sort((a, b) => a.page_number - b.page_number),
    [paperId],
  );
}

export function useAllNotes(): Note[] | undefined {
  return useLiveQuery(async () => (await db().notes.toArray()).filter(alive).sort(byDesc((n) => n.updated_at)), []);
}

export function useAllHighlights(): Highlight[] | undefined {
  return useLiveQuery(
    async () => (await db().highlights.toArray()).filter(alive).sort(byDesc((h) => h.created_at)),
    [],
  );
}

/** paperId → { notes, highlights } counts. */
export function useAnnotationCounts(): Map<string, { notes: number; highlights: number }> | undefined {
  return useLiveQuery(async () => {
    const map = new Map<string, { notes: number; highlights: number }>();
    const get = (id: string) => map.get(id) ?? (map.set(id, { notes: 0, highlights: 0 }), map.get(id)!);
    (await db().notes.toArray())
      .filter((n) => alive(n) && n.paper_id && n.content_text.trim())
      .forEach((n) => get(n.paper_id!).notes++);
    (await db().highlights.toArray()).filter(alive).forEach((h) => get(h.paper_id).highlights++);
    return map;
  }, []);
}

export function useHasLocalPdf(paperId: string): boolean | undefined {
  return useLiveQuery(async () => (await db().files.where("paper_id").equals(paperId).count()) > 0, [paperId]);
}

export function usePendingOutbox(): number | undefined {
  return useLiveQuery(() => db().outbox.count(), []);
}

/** The paper's first-page cover (a data URL), or null if none yet. Asks for one when the PDF is on this device. */
export function useThumb(paperId: string): string | null {
  const res = useLiveQuery(async () => {
    const t = await db().thumbs.get(paperId);
    if (t) return t.data_url;
    if (await db().files.get(paperId)) requestThumb(paperId);
    return null;
  }, [paperId]);
  return res ?? null;
}

export interface DayActivity {
  seconds: number;
  papers: string[];
  /** Notes and highlights created that day. */
  wrote: number;
}

/** date (YYYY-MM-DD, local) → what you read and wrote that day. */
export function useDailyActivity(): Map<string, DayActivity> | undefined {
  return useLiveQuery(async () => {
    const d = db();
    const map = new Map<string, DayActivity>();
    const get = (k: string) => {
      let v = map.get(k);
      if (!v) map.set(k, (v = { seconds: 0, papers: [], wrote: 0 }));
      return v;
    };
    for (const r of await d.activity.toArray()) {
      const v = get(r.date);
      v.seconds += r.seconds;
      if (!v.papers.includes(r.paper_id)) v.papers.push(r.paper_id);
    }
    const local = (iso: string) => dayKey(new Date(iso));
    for (const n of (await d.notes.toArray()).filter(alive)) {
      if (n.note_type === "paper" || n.note_type === "ai") continue; // notebook edits & pasted AI aren't "thoughts written"
      get(local(n.created_at)).wrote++;
    }
    for (const h of (await d.highlights.toArray()).filter(alive)) get(local(h.created_at)).wrote++;
    return map;
  }, []);
}

/** Total active reading seconds on one paper, across all days. */
export function usePaperReadingSeconds(paperId: string): number | undefined {
  return useLiveQuery(
    async () => (await db().activity.where("paper_id").equals(paperId).toArray()).reduce((s, r) => s + r.seconds, 0),
    [paperId],
  );
}

export function useMeta<T = unknown>(key: string): T | null | undefined {
  return useLiveQuery(async () => ((await db().meta.get(key))?.value as T | undefined) ?? null, [key]);
}

/** Plan items whose day falls in [from, to] (inclusive), alive only. */
export function usePlanRange(from: string, to: string): PlanItem[] | undefined {
  return useLiveQuery(
    async () => (await db().reading_plan.where("day").between(from, to, true, true).toArray()).filter(alive),
    [from, to],
  );
}

/** Seconds read per paper on one day (this device's diary). */
export function useReadingOnDay(day: string): Map<string, number> | undefined {
  return useLiveQuery(async () => {
    const rows = await db().activity.where("date").equals(day).toArray();
    return new Map(rows.map((r) => [r.paper_id, r.seconds]));
  }, [day]);
}

export function useVaultNotes(): import("../types").VaultNote[] | undefined {
  return useLiveQuery(async () => (await db().vault_notes.toArray()).filter(alive), []);
}
