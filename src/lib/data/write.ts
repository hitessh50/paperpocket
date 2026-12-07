import { currentUserId, db } from "../db/local";
import { nowIso } from "../db/ids";
import { rowKey } from "../sync/tables";
import type { OutboxItem, SyncTable } from "../types";

type Listener = () => void;
const changeListeners = new Set<Listener>();

/** Called after every local write; the sync engine subscribes to schedule a push. */
export function onLocalChange(fn: Listener) {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}
function emitChange() {
  changeListeners.forEach((l) => l());
}

export async function enqueue(item: Omit<OutboxItem, "queued_at" | "attempts">) {
  await db().outbox.put({ ...item, queued_at: nowIso(), attempts: 0 });
}

/**
 * Insert or update a row locally and queue it for sync.
 * `updated_at` and `user_id` are always stamped here.
 */
export async function putRow<T extends object>(table: SyncTable, row: T): Promise<T> {
  const stamped = { ...row, user_id: currentUserId(), updated_at: nowIso() } as T;
  const d = db();
  await d.transaction("rw", d.table(table), d.outbox, async () => {
    await d.table(table).put(stamped);
    const key = rowKey(table, stamped as Record<string, unknown>);
    await enqueue({ id: `${table}:${key}`, kind: "row", table, key });
  });
  emitChange();
  return stamped;
}

export async function putRows<T extends object>(table: SyncTable, rows: T[]) {
  if (!rows.length) return;
  const d = db();
  const uid = currentUserId();
  const ts = nowIso();
  await d.transaction("rw", d.table(table), d.outbox, async () => {
    for (const row of rows) {
      const stamped = { ...row, user_id: uid, updated_at: ts };
      await d.table(table).put(stamped);
      const key = rowKey(table, stamped as Record<string, unknown>);
      await enqueue({ id: `${table}:${key}`, kind: "row", table, key });
    }
  });
  emitChange();
}

/** Soft delete (tombstone) so the deletion syncs to other devices. */
export async function softDelete<T extends { deleted_at: string | null }>(table: SyncTable, row: T) {
  return putRow(table, { ...row, deleted_at: nowIso() });
}

export function baseRow() {
  const ts = nowIso();
  return { user_id: currentUserId(), created_at: ts, updated_at: ts, deleted_at: null as string | null };
}

export const alive = <T extends { deleted_at: string | null }>(r: T | undefined | null): r is T =>
  !!r && !r.deleted_at;

export { emitChange };
