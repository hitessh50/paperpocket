"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import { exportObsidianVault } from "@/lib/data/obsidianExport";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";

export function ObsidianExportButtons() {
  const [busy, setBusy] = useState(false);
  const run = async (pdfs: boolean) => {
    setBusy(true);
    try {
      const r = await exportObsidianVault(pdfs);
      toast(`Exported ${r.notes} notes and ${r.papers} papers${pdfs ? ` with ${r.pdfs} PDFs` : ""}`);
    } catch (e) {
      toast(`Export failed: ${(e as Error).message}`, { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button size="sm" disabled={busy} onClick={() => run(false)} data-testid="export-obsidian">
        <Download size={14} /> Obsidian vault
      </Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(true)}>
        <Download size={14} /> Obsidian vault + PDFs
      </Button>
    </>
  );
}
