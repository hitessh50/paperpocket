"use client";
import { Cloud, CloudOff, HardDrive, RefreshCw, TriangleAlert } from "lucide-react";
import { useSyncState } from "@/lib/sync/status";
import { syncNow } from "@/lib/sync/engine";
import { relativeDate } from "@/lib/format";
import { cn } from "@/components/ui/cn";

export function SyncBadge({ className }: { className?: string }) {
  const s = useSyncState();
  const map = {
    local: { icon: HardDrive, text: "Saved on this device" },
    idle: { icon: Cloud, text: s.lastSyncedAt ? `Synced ${relativeDate(s.lastSyncedAt).toLowerCase()}` : "Synced" },
    syncing: { icon: RefreshCw, text: "Syncing…" },
    offline: { icon: CloudOff, text: s.pending ? `Offline · ${s.pending} to sync` : "Offline" },
    error: { icon: TriangleAlert, text: "Sync issue" },
  } as const;
  const { icon: Icon, text } = map[s.phase];
  return (
    <button
      onClick={() => s.phase !== "local" && void syncNow()}
      title={s.error ?? text}
      className={cn(
        "flex items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-ink-3 hover:text-ink-2",
        s.phase === "error" && "text-danger",
        className,
      )}
    >
      <Icon size={14} className={s.phase === "syncing" ? "animate-spin" : undefined} />
      <span className="truncate">{text}</span>
    </button>
  );
}
