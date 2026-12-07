"use client";
import { useMemo, useState } from "react";
import { Check, CornerDownRight, Folder, FolderPlus, Plus } from "lucide-react";
import { createCollection } from "@/lib/data/collections";
import { useCollections } from "@/lib/data/hooks";
import type { Collection } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { cn } from "@/components/ui/cn";

type Row = Collection & { count: number };

/** Folders in tree order with their depth. */
export function useFolderTree() {
  const cols = useCollections();
  return useMemo(() => {
    if (!cols) return undefined;
    const ids = new Set(cols.map((c) => c.id));
    const kids = new Map<string | null, Row[]>();
    for (const c of cols) {
      const parent = c.parent_id && ids.has(c.parent_id) ? c.parent_id : null;
      kids.set(parent, [...(kids.get(parent) ?? []), c]);
    }
    const out: { folder: Row; depth: number }[] = [];
    const seen = new Set<string>();
    const walk = (parent: string | null, depth: number) => {
      for (const c of kids.get(parent) ?? []) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        out.push({ folder: c, depth });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [cols]);
}

/**
 * Checklist of all folders (nested), with "new folder" and "new subfolder".
 * Used to file a paper, and to pick folders while adding one.
 */
export function FolderTree({
  selected,
  onToggle,
}: {
  selected: Set<string>;
  onToggle: (id: string, on: boolean) => void | Promise<void>;
}) {
  const tree = useFolderTree();
  const [name, setName] = useState("");
  const [parent, setParent] = useState<string | null>(null);
  const parentName = tree?.find((t) => t.folder.id === parent)?.folder.name;

  async function create() {
    if (!name.trim()) return;
    const c = await createCollection(name, undefined, parent);
    await onToggle(c.id, true);
    setName("");
    setParent(null);
  }

  return (
    <div>
      {tree && tree.length === 0 && (
        <p className="mb-3 rounded-xl bg-surface-2 px-4 py-3 text-sm text-ink-2">
          No folders yet. Make your first one below.
        </p>
      )}
      <div className="space-y-0.5">
        {tree?.map(({ folder: c, depth }) => {
          const on = selected.has(c.id);
          return (
            <div key={c.id} className="group flex items-center" style={{ paddingLeft: depth * 22 }}>
              <button
                type="button"
                onClick={() => onToggle(c.id, !on)}
                aria-pressed={on}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors",
                  on ? "bg-accent-soft" : "hover:bg-surface-2",
                )}
              >
                {depth > 0 && <CornerDownRight size={13} className="-ml-1 shrink-0 text-ink-3" />}
                <span
                  className={cn(
                    "grid h-5 w-5 shrink-0 place-items-center rounded-md border",
                    on ? "border-accent bg-accent text-accent-ink" : "border-line-strong",
                  )}
                >
                  {on && <Check size={13} />}
                </span>
                <Folder size={16} className={cn("shrink-0", on ? "fill-accent/20 text-accent" : "text-ink-3")} />
                <span className="truncate text-[15px]">{c.name}</span>
                <span className="ml-auto pl-2 text-xs text-ink-3">{c.count}</span>
              </button>
              <button
                type="button"
                onClick={() => setParent(c.id)}
                aria-label={`New folder inside ${c.name}`}
                className="ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink"
              >
                <Plus size={16} />
              </button>
            </div>
          );
        })}
      </div>
      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        {parent && (
          <p className="mb-2 flex items-center gap-2 text-[13px] text-ink-2">
            New folder inside <b className="font-medium text-ink">{parentName}</b>
            <button type="button" onClick={() => setParent(null)} className="text-accent">
              (make it top-level)
            </button>
          </p>
        )}
        <div className="flex gap-2">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={parent ? "Subfolder name" : "New folder name"}
            autoFocus={!!parent}
            key={parent ?? "top"}
          />
          <Button type="submit" variant="subtle" className="h-11 shrink-0" disabled={!name.trim()}>
            <FolderPlus size={17} /> Create
          </Button>
        </div>
      </form>
    </div>
  );
}
