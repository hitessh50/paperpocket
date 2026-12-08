"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Link2, Network, Plus } from "lucide-react";
import { createVaultNote } from "@/lib/data/vault";
import { routes } from "@/lib/nav";
import { useVault } from "./useVault";

/** On a paper's page: vault notes that link to it (backlinks), and a way to start one. */
export function PaperMentions({ paperId, title }: { paperId: string; title: string }) {
  const router = useRouter();
  const vault = useVault();
  const back = vault?.index.backlinks(paperId) ?? [];
  const noteById = new Map((vault?.notes ?? []).map((n) => [n.id, n]));
  // A note that shares the paper's exact title would take over [[links]] to it; link by title only when unique.
  const linkable = vault?.index.resolve(title)?.id === paperId;

  return (
    <section className="mt-8" data-testid="paper-mentions">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold tracking-wide text-ink-2 uppercase">
          <Link2 size={15} /> Mentioned in your notes <span className="font-normal text-ink-3">{back.length}</span>
        </h2>
        <div className="flex items-center gap-1">
          {back.length > 0 && (
            <Link href={routes.vaultGraph(paperId)} aria-label="Local graph" className="grid h-9 w-9 place-items-center rounded-full text-ink-2 hover:bg-surface-2">
              <Network size={17} />
            </Link>
          )}
          <button
            onClick={async () => {
              const note = await createVaultNote(`Notes on ${title.length > 60 ? title.slice(0, 60) + "…" : title}`, linkable ? `Paper: [[${title}]]\n\n` : "");
              router.push(routes.vaultNote(note.id));
            }}
            className="flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-accent hover:bg-accent-soft"
          >
            <Plus size={15} /> New linked note
          </button>
        </div>
      </div>
      {back.length === 0 ? (
        <p className="text-[13.5px] text-ink-3">
          No vault notes link here yet. In any note, type [[ and pick this paper.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {back.map((b) => (
            <li key={b.noteId}>
              <Link href={routes.vaultNote(b.noteId)} className="block rounded-xl border border-line bg-surface p-3 hover:border-line-strong">
                <span className="text-[14.5px] font-medium text-ink">{noteById.get(b.noteId)?.title}</span>
                <span className="mt-1 line-clamp-2 block text-[13px] text-ink-3">{b.contexts[0]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
