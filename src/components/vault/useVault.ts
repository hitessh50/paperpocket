"use client";
import { useMemo } from "react";
import { usePapers, useVaultNotes } from "@/lib/data/hooks";
import { buildVaultIndex, type VaultIndex } from "@/lib/vault/index";
import type { Paper, VaultNote } from "@/lib/types";

/** Live vault notes, papers and the link index built from them. */
export function useVault(): { notes: VaultNote[]; papers: Paper[]; index: VaultIndex } | null {
  const notes = useVaultNotes();
  const papers = usePapers();
  return useMemo(() => {
    if (!notes || !papers) return null;
    return { notes, papers, index: buildVaultIndex(notes, papers) };
  }, [notes, papers]);
}
