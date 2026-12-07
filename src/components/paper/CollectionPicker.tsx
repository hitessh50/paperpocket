"use client";
import { useState } from "react";
import { Check, FolderPlus } from "lucide-react";
import { createCollection, setPaperInCollection } from "@/lib/data/collections";
import { useCollections, usePaperCollectionIds } from "@/lib/data/hooks";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";

export function CollectionPicker({ paperId, open, onClose }: { paperId: string; open: boolean; onClose: () => void }) {
  const cols = useCollections();
  const member = usePaperCollectionIds(paperId);
  const [name, setName] = useState("");
  return (
    <Sheet open={open} onClose={onClose} title="Collections" size="sm">
      <p className="mb-4 text-sm text-ink-2">Group papers by topic, project or theme. A paper can live in several.</p>
      <div className="space-y-1">
        {cols?.map((c) => {
          const on = member?.has(c.id) ?? false;
          return (
            <button
              key={c.id}
              onClick={() => setPaperInCollection(c.id, paperId, !on)}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-surface-2"
            >
              <span
                className={`grid h-5 w-5 place-items-center rounded-md border ${on ? "border-accent bg-accent text-accent-ink" : "border-line-strong"}`}
              >
                {on && <Check size={13} />}
              </span>
              <span className="flex-1 text-[15px]">{c.name}</span>
              <span className="text-xs text-ink-3">{c.count}</span>
            </button>
          );
        })}
      </div>
      <form
        className="mt-4 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const c = await createCollection(name);
          await setPaperInCollection(c.id, paperId, true);
          setName("");
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New collection" />
        <Button type="submit" variant="subtle" className="h-11" aria-label="Create collection">
          <FolderPlus size={17} />
        </Button>
      </form>
    </Sheet>
  );
}
