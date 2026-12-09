"use client";
/**
 * Complete backups: every table plus the PDFs themselves, in one file.
 *
 * File layout (".paperpocket"):
 *   "PAPERPOCKET-BACKUP-2\n" · 12-digit header length · "\n" · header JSON · PDF bytes back to back
 * The header lists each PDF's offset, so restoring reads one PDF at a time
 * (Blob.slice) instead of loading a several-hundred-MB file into memory.
 * Older ".json" backups (no PDFs) restore too.
 */
import { APP_NAME, CLOUD_ENABLED } from "../config";
import { currentUserId, db } from "../db/local";
import { nowIso } from "../db/ids";
import { rowKey, TABLES } from "../sync/tables";
import type { SyncTable } from "../types";
import { emitChange, enqueue } from "./write";

const MAGIC = "PAPERPOCKET-BACKUP-2\n";
const SYNCED: SyncTable[] = [
  "papers",
  "tags",
  "collections",
  "paper_texts",
  "highlights",
  "notes",
  "bookmarks",
  "paper_tags",
  "collection_papers",
  "reading_plan",
  "vault_notes",
  "ink_pages",
];

interface FileEntry {
  paper_id: string;
  offset: number;
  size: number;
  type: string;
}
interface Header {
  app: string;
  version: 2;
  exported_at: string;
  data: Record<string, Record<string, unknown>[]>;
  files: FileEntry[];
}

export interface BackupResult {
  blob: Blob;
  name: string;
  papers: number;
  pdfs: number;
}

/** Build a full backup (tables + PDFs). Deleted rows are kept so deletions survive a restore. */
export async function buildBackup(): Promise<BackupResult> {
  const d = db();
  const data: Header["data"] = {};
  for (const t of [...SYNCED, "activity"] as const) data[t] = (await d.table(t).toArray()) as Record<string, unknown>[];
  const files: FileEntry[] = [];
  const blobs: Blob[] = [];
  let offset = 0;
  for (const f of await d.files.toArray()) {
    files.push({ paper_id: f.paper_id, offset, size: f.blob.size, type: f.blob.type || "application/pdf" });
    blobs.push(f.blob);
    offset += f.blob.size;
  }
  const header: Header = { app: APP_NAME, version: 2, exported_at: nowIso(), data, files };
  const json = new TextEncoder().encode(JSON.stringify(header));
  const blob = new Blob([MAGIC, String(json.byteLength).padStart(12, "0"), "\n", json, ...blobs], {
    type: "application/octet-stream",
  });
  const papers = data.papers.filter((p) => !p.deleted_at).length;
  return { blob, name: `${APP_NAME.toLowerCase()}-backup-${nowIso().slice(0, 10)}.paperpocket`, papers, pdfs: files.length };
}

/** Save the backup to Downloads and remember when, for the gentle reminder on Home. */
export async function downloadBackup(): Promise<BackupResult> {
  const b = await buildBackup();
  const url = URL.createObjectURL(b.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = b.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  await markBackedUp();
  return b;
}

export async function markBackedUp() {
  await db().meta.put({ key: "last_backup_at", value: nowIso() });
}

async function readHeader(file: Blob): Promise<{ header: Header; base: number } | { legacy: Record<string, Record<string, unknown>[]> }> {
  const head = await file.slice(0, MAGIC.length + 13).text();
  if (head.startsWith(MAGIC)) {
    const len = Number(head.slice(MAGIC.length, MAGIC.length + 12));
    const start = MAGIC.length + 13;
    if (!Number.isFinite(len) || len <= 0) throw new Error("This backup file is damaged.");
    const header = JSON.parse(await file.slice(start, start + len).text()) as Header;
    return { header, base: start + len };
  }
  let parsed: { data?: Record<string, Record<string, unknown>[]> };
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error(`This isn't a ${APP_NAME} backup file.`);
  }
  if (!parsed?.data?.papers) throw new Error(`This isn't a ${APP_NAME} backup file.`);
  return { legacy: parsed.data };
}

export interface RestoreResult {
  papers: number;
  pdfs: number;
  updated: number;
}

/**
 * Merge a backup into this device. Nothing here is overwritten by older data:
 * a row is only replaced when the backup's copy is newer. Safe to run twice.
 */
export async function restoreBackup(file: Blob): Promise<RestoreResult> {
  const parsed = await readHeader(file);
  const data = "legacy" in parsed ? parsed.legacy : parsed.header.data;
  const d = db();
  const uid = currentUserId();
  let updated = 0;

  for (const t of SYNCED) {
    const rows = data[t];
    if (!Array.isArray(rows) || !rows.length) continue;
    const table = d.table(t);
    await d.transaction("rw", table, d.outbox, async () => {
      for (const raw of rows) {
        const row: Record<string, unknown> = { ...raw, user_id: uid };
        const keys = TABLES[t].keys;
        if (keys.some((k) => row[k] == null)) continue;
        const pk = keys.length > 1 ? keys.map((k) => row[k]) : row[keys[0]];
        const existing = (await table.get(pk as never)) as { updated_at?: string } | undefined;
        if (existing && String(existing.updated_at ?? "") >= String(row.updated_at ?? "")) continue;
        await table.put(row);
        updated++;
        if (CLOUD_ENABLED) {
          const key = rowKey(t, row);
          await enqueue({ id: `${t}:${key}`, kind: "row", table: t, key });
        }
      }
    });
  }

  // Reading diary: keep the larger count per day+paper, so restoring twice never doubles it.
  const act = data.activity;
  if (Array.isArray(act)) {
    await d.transaction("rw", d.activity, async () => {
      for (const r of act as { date?: string; paper_id?: string; seconds?: number; updated_at?: string }[]) {
        if (!r.date || !r.paper_id || !(Number(r.seconds) > 0)) continue;
        const cur = await d.activity.get([r.date, r.paper_id]);
        if (!cur || cur.seconds < Number(r.seconds))
          await d.activity.put({ date: r.date, paper_id: r.paper_id, seconds: Number(r.seconds), updated_at: r.updated_at ?? nowIso() });
      }
    });
  }

  let pdfs = 0;
  if (!("legacy" in parsed)) {
    for (const f of parsed.header.files) {
      if (await d.files.get(f.paper_id)) continue;
      const blob = file.slice(parsed.base + f.offset, parsed.base + f.offset + f.size, f.type);
      if (blob.size !== f.size) throw new Error("This backup file is incomplete (it may not have finished downloading).");
      // Copy into memory-backed storage so the record doesn't depend on the picked file staying readable.
      const bytes = new Blob([await blob.arrayBuffer()], { type: f.type });
      await d.files.put({ paper_id: f.paper_id, blob: bytes, size: bytes.size, cached_at: nowIso() });
      if (CLOUD_ENABLED) await enqueue({ id: `upload:${f.paper_id}`, kind: "upload", key: f.paper_id });
      pdfs++;
    }
  }

  emitChange();
  const papers = (data.papers ?? []).filter((p) => !p.deleted_at).length;
  return { papers, pdfs, updated };
}
