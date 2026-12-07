"use client";
import { HardDriveDownload } from "lucide-react";
import { useState } from "react";
import { CLOUD_ENABLED } from "@/lib/config";
import { db } from "@/lib/db/local";
import { downloadBackup } from "@/lib/data/backup";
import { useMeta } from "@/lib/data/hooks";
import type { Paper } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";

const DAY = 86_400_000;

/**
 * Everything lives only on this phone, so a quiet reminder to save a backup:
 * two days after your first paper, then every two weeks. "Later" hides it for a week.
 */
export function BackupNudge({ papers }: { papers: Paper[] }) {
  const last = useMeta<string>("last_backup_at");
  const snooze = useMeta<string>("backup_snooze_until");
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  if (CLOUD_ENABLED || last === undefined || snooze === undefined || !papers.length) return null;
  if (snooze && Date.parse(snooze) > now) return null;
  const oldest = Math.min(...papers.map((p) => Date.parse(p.created_at)));
  const due = last ? now - Date.parse(last) > 14 * DAY : now - oldest > 2 * DAY;
  if (!due) return null;

  return (
    <div role="status" className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 animate-fade-up">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
        <HardDriveDownload size={16} />
      </span>
      <p className="min-w-0 flex-1 text-[13px] leading-snug text-ink-2">
        {last ? "It's been a while since your last backup." : "Your library lives only on this phone."} Save a copy?
      </p>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => void db().meta.put({ key: "backup_snooze_until", value: new Date(Date.now() + 7 * DAY).toISOString() })}
      >
        Later
      </Button>
      <Button
        size="sm"
        variant="primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const b = await downloadBackup();
            toast(`Backup saved to Downloads (${b.papers} papers, ${b.pdfs} PDFs).`);
          } catch (e) {
            toast((e as Error).message, { tone: "error" });
          } finally {
            setBusy(false);
          }
        }}
      >
        Back up
      </Button>
    </div>
  );
}
