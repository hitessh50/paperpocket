"use client";
/**
 * Offline-first sync between the on-device database and Supabase.
 *
 * Model
 *  - Every local write lands in IndexedDB and in the `outbox` (see data/write.ts).
 *  - push(): uploads queued PDFs, then upserts queued rows in parent→child order.
 *  - pull(): fetches rows changed on the server since the last cursor and
 *    stores them locally, skipping rows that still have unpushed local edits.
 *  - Deletions are tombstones (`deleted_at`), so they propagate like edits.
 *  - Conflicts resolve as last-write-wins (the server stamps updated_at).
 */
import { CLOUD_ENABLED, STORAGE_BUCKET } from "../config";
import { currentUserId, db, getMeta, setMeta } from "../db/local";
import { onLocalChange } from "../data/write";
import { supabase } from "../supabase/client";
import type { OutboxItem, SyncTable } from "../types";
import { PUSH_ORDER, TABLES, dexieKey, isMissingTable, rowKey } from "./tables";
import { getSyncState, setSyncState } from "./status";

const PAGE = 500;
const MAX_ATTEMPTS = 6;
/** Re-read a small window before the cursor to absorb clock skew between commits. */
const OVERLAP_MS = 5_000;

let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;

class OfflineError extends Error {}

function isNetworkError(e: unknown) {
  const msg = String((e as { message?: string })?.message ?? e);
  return (
    (typeof navigator !== "undefined" && !navigator.onLine) ||
    /Failed to fetch|NetworkError|Load failed|network|fetch failed|timeout/i.test(msg)
  );
}

async function refreshPending() {
  try {
    setSyncState({ pending: await db().outbox.count() });
  } catch {
    /* db closed */
  }
}

/** Remove an outbox item only if it was not re-queued while we were pushing it. */
async function ack(item: OutboxItem) {
  const d = db();
  await d.transaction("rw", d.outbox, async () => {
    const cur = await d.outbox.get(item.id);
    if (cur && cur.queued_at === item.queued_at) await d.outbox.delete(item.id);
  });
}

async function fail(item: OutboxItem, error: string) {
  await db().outbox.update(item.id, { attempts: item.attempts + 1, last_error: error });
}

async function pushFiles(items: OutboxItem[]) {
  const sb = supabase()!;
  for (const item of items) {
    if (item.attempts >= MAX_ATTEMPTS) continue;
    if (item.kind === "upload") {
      const paperId = item.key!;
      const [file, paper] = await Promise.all([db().files.get(paperId), db().papers.get(paperId)]);
      if (!file || !paper?.pdf_storage_path) {
        await ack(item);
        continue;
      }
      const { error } = await sb.storage
        .from(STORAGE_BUCKET)
        .upload(paper.pdf_storage_path, file.blob, { upsert: true, contentType: "application/pdf" });
      if (error) {
        if (isNetworkError(error)) throw new OfflineError(error.message);
        await fail(item, error.message);
      } else await ack(item);
    } else if (item.kind === "remove-file") {
      const { error } = await sb.storage.from(STORAGE_BUCKET).remove([item.path!]);
      if (error && isNetworkError(error)) throw new OfflineError(error.message);
      await ack(item);
    }
  }
}

async function pushRows(table: SyncTable, items: OutboxItem[]) {
  const sb = supabase()!;
  const d = db();
  const uid = currentUserId();
  for (let i = 0; i < items.length; i += PAGE) {
    const batch = items.slice(i, i + PAGE).filter((it) => it.attempts < MAX_ATTEMPTS);
    const rows: Record<string, unknown>[] = [];
    const present: OutboxItem[] = [];
    for (const it of batch) {
      const row = await d.table(table).get(dexieKey(table, it.key!) as never);
      if (!row) {
        await ack(it);
        continue;
      }
      // Never push rows that belong to another identity.
      rows.push({ ...row, user_id: uid });
      present.push(it);
    }
    if (!rows.length) continue;
    const onConflict = TABLES[table].keys.join(",");
    const { error } = await sb.from(table).upsert(rows, { onConflict });
    if (!error) {
      for (const it of present) await ack(it);
      continue;
    }
    if (isNetworkError(error)) throw new OfflineError(error.message);
    // Server not set up for this table yet: keep the changes queued for later.
    if (TABLES[table].optional && isMissingTable(error)) return;
    // Isolate the failing row(s) so one bad record never blocks the rest.
    for (let j = 0; j < rows.length; j++) {
      const r = await sb.from(table).upsert([rows[j]], { onConflict });
      if (!r.error) await ack(present[j]);
      else if (isNetworkError(r.error)) throw new OfflineError(r.error.message);
      else await fail(present[j], r.error.message);
    }
  }
}

async function push() {
  const all = await db().outbox.orderBy("queued_at").toArray();
  if (!all.length) return;
  // Files first, so a row that references a PDF never arrives before the PDF.
  await pushFiles(all.filter((i) => i.kind !== "row"));
  for (const table of PUSH_ORDER) {
    const items = all.filter((i) => i.kind === "row" && i.table === table);
    if (items.length) await pushRows(table, items);
  }
}

async function pull() {
  const sb = supabase()!;
  const d = db();
  for (const table of PUSH_ORDER) {
    const cursorKey = `pull:${table}`;
    const cursor = (await getMeta<string>(cursorKey)) ?? "1970-01-01T00:00:00Z";
    const since = new Date(new Date(cursor).getTime() - OVERLAP_MS).toISOString();
    let offset = 0;
    let newest = cursor;
    for (;;) {
      const { data, error } = await sb
        .from(table)
        .select(TABLES[table].select ?? "*")
        .gt("updated_at", since)
        .order("updated_at", { ascending: true })
        .range(offset, offset + PAGE - 1);
      if (error) {
        if (isNetworkError(error)) throw new OfflineError(error.message);
        if (TABLES[table].optional && isMissingTable(error)) break;
        throw new Error(`${table}: ${error.message}`);
      }
      const rows = (data ?? []) as unknown as Record<string, unknown>[];
      if (rows.length) {
        await d.transaction("rw", d.table(table), d.outbox, async () => {
          for (const row of rows) {
            const key = rowKey(table, row);
            if (await d.outbox.get(`${table}:${key}`)) continue; // local edit wins until pushed
            await d.table(table).put(row);
          }
        });
        const last = rows[rows.length - 1].updated_at as string;
        if (last > newest) newest = last;
      }
      if (rows.length < PAGE) break;
      offset += PAGE;
    }
    await setMeta(cursorKey, newest);
  }
}

async function runOnce() {
  if (!CLOUD_ENABLED || !supabase()) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    setSyncState({ phase: "offline" });
    await refreshPending();
    return;
  }
  const { data } = await supabase()!.auth.getSession();
  if (!data.session) return;
  setSyncState({ phase: "syncing", error: null });
  try {
    await push();
    await pull();
    await refreshPending();
    const failing = await db().outbox.filter((i) => i.attempts >= MAX_ATTEMPTS).count();
    setSyncState({
      phase: failing ? "error" : "idle",
      lastSyncedAt: new Date().toISOString(),
      error: failing ? `${failing} change(s) could not be saved to the cloud.` : null,
    });
  } catch (e) {
    await refreshPending();
    if (e instanceof OfflineError || isNetworkError(e)) setSyncState({ phase: "offline" });
    else setSyncState({ phase: "error", error: (e as Error).message });
  }
}

/** Run a sync now (coalesces concurrent requests). */
export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await runOnce();
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

function schedule(ms = 1500) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}

/** Wire up automatic sync triggers. Safe to call more than once. */
export function startSync() {
  if (!CLOUD_ENABLED) {
    setSyncState({ phase: "local" });
    return () => {};
  }
  if (started) return () => {};
  started = true;
  const offChange = onLocalChange(() => {
    void refreshPending();
    schedule();
  });
  const onOnline = () => schedule(300);
  const onOffline = () => setSyncState({ phase: "offline" });
  const onVisible = () => document.visibilityState === "visible" && schedule(300);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", onVisible);
  const interval = setInterval(() => void syncNow(), 60_000);
  void syncNow();
  return () => {
    started = false;
    offChange();
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    document.removeEventListener("visibilitychange", onVisible);
    clearInterval(interval);
  };
}

export { getSyncState };
