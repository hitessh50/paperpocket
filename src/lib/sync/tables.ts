import type { SyncTable } from "../types";

interface TableSpec {
  /** Primary-key columns. */
  keys: string[];
  /** Columns to pull (defaults to "*"). */
  select?: string;
}

export const TABLES: Record<SyncTable, TableSpec> = {
  papers: { keys: ["id"] },
  tags: { keys: ["id"] },
  collections: { keys: ["id"] },
  paper_texts: {
    keys: ["paper_id"],
    // Skip the server-side search vector.
    select: "paper_id,user_id,pages,page_count,created_at,updated_at,deleted_at",
  },
  notes: { keys: ["id"] },
  highlights: { keys: ["id"] },
  bookmarks: { keys: ["id"] },
  paper_tags: { keys: ["paper_id", "tag_id"] },
  collection_papers: { keys: ["collection_id", "paper_id"] },
};

/** Parents before children so foreign keys are always satisfied. */
export const PUSH_ORDER: SyncTable[] = [
  "papers",
  "tags",
  "collections",
  "paper_texts",
  "highlights",
  "notes",
  "bookmarks",
  "paper_tags",
  "collection_papers",
];

export function rowKey(table: SyncTable, row: Record<string, unknown>): string {
  return TABLES[table].keys.map((k) => String(row[k])).join("|");
}

/** Dexie primary key for a stored key string. */
export function dexieKey(table: SyncTable, key: string): string | string[] {
  const parts = key.split("|");
  return TABLES[table].keys.length > 1 ? parts : parts[0];
}
