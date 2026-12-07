"use client";
import { useSyncExternalStore } from "react";

export interface SyncState {
  phase: "local" | "idle" | "syncing" | "offline" | "error";
  lastSyncedAt: string | null;
  pending: number;
  error: string | null;
}

let state: SyncState = { phase: "local", lastSyncedAt: null, pending: 0, error: null };
const listeners = new Set<() => void>();

export function setSyncState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getSyncState() {
  return state;
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state,
  );
}
