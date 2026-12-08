"use client";
import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, Network, Pin, Plus, Search, X } from "lucide-react";
import { createVaultNote, getOrCreateDailyNote } from "@/lib/data/vault";
import { terms } from "@/lib/data/search";
import { relativeDate } from "@/lib/format";
import { routes } from "@/lib/nav";
import type { VaultNote } from "@/lib/types";
import { NotesTabs } from "@/components/vault/NotesTabs";
import { useVault } from "@/components/vault/useVault";
import { openSwitcher } from "@/components/vault/QuickSwitcher";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Chip, EmptyState, Spinner } from "@/components/ui/misc";

/** First line of real text, with Markdown syntax stripped, for previews. */
function preview(md: string): string {
  for (const raw of md.split("\n")) {
    const line = raw
      .replace(/^#{1,6}\s+/, "")
      .replace(/^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, "")
      .replace(/^>\s?/, "")
      .replace(/!?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_m, t, a) => a ?? t)
      .replace(/[*_`~]/g, "")
      .trim();
    if (line && !/^(-{3,}|```)/.test(line)) return line;
  }
  return "";
}

function VaultHome() {
  const router = useRouter();
  const params = useSearchParams();
  const tag = params.get("tag");
  const vault = useVault();
  const [q, setQ] = useState("");

  const list = useMemo(() => {
    if (!vault) return null;
    const ts = terms(q);
    const tagged = tag ? new Set(vault.index.tags.find(([t]) => t === tag)?.[1] ?? []) : null;
    return vault.notes
      .filter((n) => !tagged || tagged.has(n.id))
      .filter((n) => !ts.length || ts.every((t) => `${n.title}\n${n.content}`.toLowerCase().includes(t)))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at));
  }, [vault, q, tag]);

  const open = (n: VaultNote) => router.push(routes.vaultNote(n.id));

  return (
    <div className="mx-auto max-w-3xl px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-12 sm:px-8 sm:pt-10">
      <header className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-[2rem] leading-tight font-medium tracking-tight">Notes</h1>
          <p className="mt-1 text-[13px] text-ink-3">Your own linked notes: connect ideas with [[links]] and #tags</p>
        </div>
        <button
          onClick={openSwitcher}
          aria-label="Go to a note or paper"
          title="Go to (Ctrl+O)"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-surface-2"
          data-testid="switcher-open"
        >
          <Search size={19} />
        </button>
      </header>
      <NotesTabs active="vault" />

      <div className="mb-4 grid grid-cols-3 gap-2">
        <Button variant="primary" onClick={async () => open(await createVaultNote())} data-testid="vault-new">
          <Plus size={16} /> New
        </Button>
        <Button variant="subtle" onClick={async () => open(await getOrCreateDailyNote())} data-testid="vault-today">
          <CalendarDays size={16} /> Today
        </Button>
        <Button variant="subtle" onClick={() => router.push(routes.vaultGraph())} data-testid="vault-graph">
          <Network size={16} /> Graph
        </Button>
      </div>

      <div className="relative mb-3">
        <Search size={16} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your vault" className="pl-10" />
      </div>

      {vault && vault.index.tags.length > 0 && (
        <div className="no-scrollbar -mx-5 mb-4 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:px-0" data-testid="vault-tags">
          {tag && (
            <Chip active onClick={() => router.replace(routes.vault)}>
              <X size={13} /> #{tag}
            </Chip>
          )}
          {vault.index.tags
            .filter(([t]) => t !== tag)
            .slice(0, 30)
            .map(([t, ids]) => (
              <Chip key={t} onClick={() => router.replace(`/vault?tag=${encodeURIComponent(t)}`)}>
                #{t} <span className="text-ink-3">{ids.length}</span>
              </Chip>
            ))}
        </div>
      )}

      {!list ? (
        <div className="grid h-40 place-items-center">
          <Spinner />
        </div>
      ) : list.length === 0 ? (
        vault!.notes.length === 0 ? (
          <EmptyState icon={<Network size={24} />} title="Your vault is empty">
            Write notes that aren&apos;t tied to one paper, and link them together: type [[ to link a note or a paper. Tap
            Today for a daily note with your reading plan.
          </EmptyState>
        ) : (
          <p className="py-8 text-center text-[14px] text-ink-3">No notes match.</p>
        )
      ) : (
        <ul className="flex flex-col gap-2" data-testid="vault-list">
          {list.map((n) => {
            const links = vault!.index.outgoing(n.id).length;
            const back = vault!.index.backlinks(n.id).length;
            return (
              <li key={n.id}>
                <Link
                  href={routes.vaultNote(n.id)}
                  className="block rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong"
                >
                  <div className="flex items-center gap-2">
                    {n.pinned && <Pin size={13} className="shrink-0 text-accent" />}
                    <span className="line-clamp-1 font-serif text-[17px] font-medium text-ink">{n.title}</span>
                  </div>
                  {preview(n.content) && <p className="mt-1 line-clamp-2 text-[13.5px] leading-relaxed text-ink-2">{preview(n.content)}</p>}
                  <p className="mt-2 text-[12px] text-ink-3">
                    {[relativeDate(n.updated_at), links ? `${links} link${links > 1 ? "s" : ""}` : null, back ? `${back} backlink${back > 1 ? "s" : ""}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function VaultPage() {
  return (
    <Suspense
      fallback={
        <div className="grid h-60 place-items-center">
          <Spinner />
        </div>
      }
    >
      <VaultHome />
    </Suspense>
  );
}
