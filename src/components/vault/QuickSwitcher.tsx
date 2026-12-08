"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Plus, BookOpen } from "lucide-react";
import { createVaultNote } from "@/lib/data/vault";
import { titleKey } from "@/lib/vault/links";
import { routes } from "@/lib/nav";
import { Sheet } from "@/components/ui/Sheet";
import { Input } from "@/components/ui/Input";
import { cn } from "@/components/ui/cn";
import { useVault } from "./useVault";

export const OPEN_SWITCHER = "pp:switcher";
export const openSwitcher = () => window.dispatchEvent(new Event(OPEN_SWITCHER));

/** Jump to any note or paper by name (Ctrl/Cmd+O), or create a note. */
export function QuickSwitcher() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener(OPEN_SWITCHER, show);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener(OPEN_SWITCHER, show);
      window.removeEventListener("keydown", key);
    };
  }, []);
  if (!open) return null;
  return <Switcher onClose={() => setOpen(false)} />;
}

function Switcher({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const vault = useVault();
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);

  const items = useMemo(() => {
    if (!vault) return [];
    const k = titleKey(q);
    const all = [
      ...vault.notes.map((n) => ({ kind: "note" as const, id: n.id, title: n.title, at: n.updated_at })),
      ...vault.papers.map((p) => ({ kind: "paper" as const, id: p.id, title: p.title, at: p.last_opened_at ?? p.created_at })),
    ];
    const rank = (t: string) => {
      const tk = titleKey(t);
      if (!k) return 1;
      if (tk.startsWith(k)) return 0;
      if (tk.includes(k)) return 1;
      return k.split(" ").every((w) => tk.includes(w)) ? 2 : 9;
    };
    return all
      .map((x) => ({ x, r: rank(x.title) }))
      .filter((y) => y.r < 9)
      .sort((a, b) => a.r - b.r || b.x.at.localeCompare(a.x.at))
      .slice(0, 12)
      .map((y) => y.x);
  }, [vault, q]);
  const canCreate = q.trim() && !items.some((i) => i.kind === "note" && titleKey(i.title) === titleKey(q));
  const count = items.length + (canCreate ? 1 : 0);

  const go = async (i: number) => {
    onClose();
    const it = items[i];
    if (it) router.push(it.kind === "note" ? routes.vaultNote(it.id) : routes.paper(it.id));
    else if (canCreate) router.push(routes.vaultNote((await createVaultNote(q.trim())).id));
  };

  return (
    <Sheet open onClose={onClose} title="Go to" size="md">
      <Input
        autoFocus
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setCursor(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setCursor((c) => Math.min(count - 1, c + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setCursor((c) => Math.max(0, c - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            void go(cursor);
          }
        }}
        placeholder="Find a note or paper, or name a new note"
        data-testid="switcher-input"
      />
      <ul className="mt-3 flex flex-col" data-testid="switcher-list">
        {items.map((it, i) => (
          <li key={`${it.kind}:${it.id}`}>
            <button
              onClick={() => go(i)}
              className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-surface-2", i === cursor && "bg-surface-2")}
            >
              {it.kind === "note" ? <FileText size={16} className="shrink-0 text-accent" /> : <BookOpen size={16} className="shrink-0 text-ink-3" />}
              <span className="line-clamp-1 text-[14.5px] text-ink">{it.title}</span>
            </button>
          </li>
        ))}
        {canCreate && (
          <li>
            <button
              onClick={() => go(items.length)}
              className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-surface-2", cursor === items.length && "bg-surface-2")}
            >
              <Plus size={16} className="shrink-0 text-accent" />
              <span className="text-[14.5px] text-ink-2">Create note “{q.trim()}”</span>
            </button>
          </li>
        )}
      </ul>
    </Sheet>
  );
}
