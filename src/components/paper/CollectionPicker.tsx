"use client";
import { setPaperInCollection } from "@/lib/data/collections";
import { usePaperCollectionIds } from "@/lib/data/hooks";
import { FolderTree } from "@/components/folders/FolderTree";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";

/** File one paper into folders. */
export function CollectionPicker({ paperId, open, onClose }: { paperId: string; open: boolean; onClose: () => void }) {
  const member = usePaperCollectionIds(paperId);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Put in folders"
      size="sm"
      footer={
        <div className="flex justify-end">
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <p className="mb-4 text-sm text-ink-2">Tap a folder to put this paper in it. A paper can be in more than one.</p>
      <FolderTree selected={member ?? new Set()} onToggle={(id, on) => setPaperInCollection(id, paperId, on)} />
    </Sheet>
  );
}
