"use client";
import { CLOUD_ENABLED } from "../config";
import { currentUserId, dbNameFor, LOCAL_USER_ID, PaperPocketDB, db } from "../db/local";
import type { Paper, SyncTable } from "../types";
import { storagePathFor } from "./papers";
import { emitChange, enqueue, putRows } from "./write";
import Dexie from "dexie";

const TABLES: SyncTable[] = ["papers", "tags", "collections", "paper_texts", "notes", "highlights", "bookmarks", "paper_tags", "collection_papers", "reading_plan", "vault_notes", "ink_pages"];

/** Count papers in the device-only library (from before Supabase was connected). */
export async function localLibrarySize(): Promise<number> {
  if (!CLOUD_ENABLED) return 0;
  if (!(await Dexie.exists(dbNameFor(LOCAL_USER_ID)))) return 0;
  const local = new PaperPocketDB(dbNameFor(LOCAL_USER_ID));
  try {
    if (await local.meta.get("imported_to_cloud")) return 0;
    return await local.papers.filter((p) => !p.deleted_at).count();
  } finally {
    local.close();
  }
}

/** Copy the device-only library into the signed-in account (and queue it for upload). */
export async function importLocalLibrary(): Promise<number> {
  const local = new PaperPocketDB(dbNameFor(LOCAL_USER_ID));
  const uid = currentUserId();
  try {
    let count = 0;
    for (const t of TABLES) {
      let rows = (await local.table(t).toArray()) as Record<string, unknown>[];
      if (t === "papers") {
        rows = rows.map((p) => ({
          ...p,
          pdf_storage_path: (p as unknown as Paper).pdf_storage_path ? storagePathFor(uid, p.id as string) : null,
        }));
        count = rows.filter((r) => !r.deleted_at).length;
      }
      await putRows(t, rows.map((r) => ({ ...r, user_id: uid })));
    }
    // Reading history stays on this device (it isn't synced); keep it for the calendar.
    const target = db();
    for (const a of await local.activity.toArray()) {
      const cur = await target.activity.get([a.date, a.paper_id]);
      if (!cur || cur.seconds < a.seconds) await target.activity.put(a);
    }
    for (const f of await local.files.toArray()) {
      await db().files.put(f);
      await enqueue({ id: `upload:${f.paper_id}`, kind: "upload", key: f.paper_id });
    }
    await local.meta.put({ key: "imported_to_cloud", value: new Date().toISOString() });
    emitChange();
    return count;
  } finally {
    local.close();
  }
}
