"use client";
import { useEffect, useState } from "react";
import { Upload } from "lucide-react";
import { importLocalLibrary, localLibrarySize } from "@/lib/data/migrate";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";

/** After signing in: offer to move papers saved on this device (before sync) into the account. */
export function ImportNudge() {
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void localLibrarySize().then(setCount);
  }, []);
  if (!count) return null;
  return (
    <div className="animate-fade-up rounded-[1.25rem] border border-accent/25 bg-accent-soft/60 p-4 sm:p-5" data-testid="import-nudge">
      <p className="text-[15px] text-ink">
        This device has {count} paper{count === 1 ? "" : "s"} saved before you signed in.
      </p>
      <p className="mt-1 text-sm text-ink-2">Move them into your account so they sync to your other devices.</p>
      <Button
        size="sm"
        variant="primary"
        className="mt-3"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const n = await importLocalLibrary();
          setCount(0);
          toast(`Imported ${n} paper${n === 1 ? "" : "s"}. Uploading in the background.`);
        }}
      >
        <Upload size={14} /> {busy ? "Importing…" : "Import into my account"}
      </Button>
    </div>
  );
}
