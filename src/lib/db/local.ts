import Dexie, { type Table } from "dexie";
import type {
  Bookmark,
  Collection,
  CollectionPaper,
  Highlight,
  LocalFile,
  Note,
  OutboxItem,
  Paper,
  PaperTag,
  PaperText,
  PlanItem,
  Tag,
  VaultNote,
  InkPage,
} from "../types";

/** One day's active reading time on one paper. `date` is the local calendar day, YYYY-MM-DD. */
export interface ActivityRow {
  date: string;
  paper_id: string;
  seconds: number;
  updated_at: string;
}

/**
 * On-device database (IndexedDB via Dexie).
 *
 * Every screen reads from here, which is what makes the app instant and
 * offline-capable. In cloud mode the sync engine mirrors these tables to
 * Supabase; in local mode this *is* the persistent store.
 *
 * One database per account so that switching accounts never mixes data.
 */
export class PaperPocketDB extends Dexie {
  papers!: Table<Paper, string>;
  notes!: Table<Note, string>;
  highlights!: Table<Highlight, string>;
  bookmarks!: Table<Bookmark, string>;
  tags!: Table<Tag, string>;
  paper_tags!: Table<PaperTag, [string, string]>;
  collections!: Table<Collection, string>;
  collection_papers!: Table<CollectionPaper, [string, string]>;
  paper_texts!: Table<PaperText, string>;
  files!: Table<LocalFile, string>;
  outbox!: Table<OutboxItem, string>;
  meta!: Table<{ key: string; value: unknown }, string>;
  /** First-page cover images, made on this device (never synced; cheap to remake). */
  thumbs!: Table<{ paper_id: string; data_url: string; made_at: string }, string>;
  /** Seconds of active reading per day per paper (this device's diary; not synced). */
  activity!: Table<ActivityRow, [string, string]>;
  reading_plan!: Table<PlanItem, string>;
  vault_notes!: Table<VaultNote, string>;
  ink_pages!: Table<InkPage, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      papers: "id, updated_at, created_at, last_opened_at, reading_status, doi, arxiv_id, file_hash, is_favorite",
      notes: "id, paper_id, note_type, updated_at, created_at, [paper_id+note_type]",
      highlights: "id, paper_id, updated_at, created_at",
      bookmarks: "id, paper_id, updated_at",
      tags: "id, name, updated_at",
      paper_tags: "[paper_id+tag_id], paper_id, tag_id, updated_at",
      collections: "id, name, updated_at",
      collection_papers: "[collection_id+paper_id], collection_id, paper_id, updated_at",
      paper_texts: "paper_id, updated_at",
      files: "paper_id, cached_at",
      outbox: "id, queued_at",
      meta: "key",
    });
    this.version(2).stores({ thumbs: "paper_id" });
    this.version(3).stores({ activity: "[date+paper_id], date, paper_id" });
    this.version(4).stores({ reading_plan: "id, day, paper_id, updated_at" });
    this.version(5).stores({ vault_notes: "id, title, day, updated_at" });
    this.version(6).stores({ ink_pages: "id, paper_id, [paper_id+page_number], updated_at" });
  }
}

let current: PaperPocketDB | null = null;
let currentUser: string | null = null;

export const LOCAL_USER_ID = "local";

export function dbNameFor(userId: string) {
  return userId === LOCAL_USER_ID ? "paperpocket-local" : `paperpocket-${userId}`;
}

/** Open (or switch to) the database for a user. */
export function openDb(userId: string): PaperPocketDB {
  if (current && currentUser === userId) return current;
  current?.close();
  current = new PaperPocketDB(dbNameFor(userId));
  currentUser = userId;
  return current;
}

export function db(): PaperPocketDB {
  if (!current) throw new Error("Database not opened yet");
  return current;
}

export function currentUserId(): string {
  if (!currentUser) throw new Error("No active user");
  return currentUser;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const row = await db().meta.get(key);
  return row?.value as T | undefined;
}

export async function setMeta(key: string, value: unknown) {
  await db().meta.put({ key, value });
}
