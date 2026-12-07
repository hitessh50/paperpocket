"use client";
import { ArchiveRestore, HardDriveDownload } from "lucide-react";
import { useRef, useState } from "react";
import { downloadBackup, restoreBackup } from "@/lib/data/backup";
import { useMeta } from "@/lib/data/hooks";
import { relativeDate } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/misc";
import { toast } from "@/components/ui/Toast";

/** Back up everything (PDFs included) to a file, and restore from one. */
export function BackupControls() {
  const last = useMeta<string>("last_backup_at");
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="primary"
          disabled={!!busy}
          onClick={async () => {
            setBusy("Preparing your backup…");
            try {
              const b = await downloadBackup();
              toast(`Backup saved: ${b.papers} papers, ${b.pdfs} PDFs. Check your Downloads.`);
            } catch (e) {
              toast((e as Error).message || "Couldn't make the backup.", { tone: "error" });
            } finally {
              setBusy(null);
            }
          }}
        >
          <HardDriveDownload size={14} /> Back up everything
        </Button>
        <Button size="sm" disabled={!!busy} onClick={() => input.current?.click()}>
          <ArchiveRestore size={14} /> Restore from a backup
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        data-testid="restore-input"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy("Restoring…");
          try {
            const r = await restoreBackup(f);
            toast(
              r.updated || r.pdfs
                ? `Restored: ${r.papers} papers in the backup, ${r.pdfs} PDFs added.`
                : "Everything in that backup is already here.",
            );
          } catch (err) {
            toast((err as Error).message || "Couldn't restore that file.", { tone: "error" });
          } finally {
            setBusy(null);
          }
        }}
      />
      <p className="mt-3 flex items-center gap-2 text-[13px] text-ink-3">
        {busy ? (
          <>
            <Spinner size={13} /> {busy}
          </>
        ) : last ? (
          `Last backup ${relativeDate(last).toLowerCase()}.`
        ) : (
          "No backup yet."
        )}
      </p>
      <p className="mt-1 text-[13px] text-ink-3">
        One file with your papers, PDFs, notes, highlights, folders and reading history. Keep a copy in Google Drive
        or on your computer. Restoring adds what&apos;s missing and never overwrites newer changes.
      </p>
    </div>
  );
}
