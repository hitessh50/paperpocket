"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ArrowDownUp, FolderOpen, FolderPlus, Library, MoreHorizontal, Pencil, Plus, Search, Star, Trash2, X } from "lucide-react";
import { createCollection, deleteCollection, updateCollection } from "@/lib/data/collections";
import { useAnnotationCounts, useCollectionMap, useCollections, usePaperTagMap, usePapers, useTags } from "@/lib/data/hooks";
import { normalizeTitle } from "@/lib/metadata/normalize";
import { routes } from "@/lib/nav";
import type { ReadingStatus } from "@/lib/types";
import { PaperRow } from "@/components/library/PaperCard";
import { Button, IconButton } from "@/components/ui/Button";
import { Field, Input, Textarea } from "@/components/ui/Input";
import { Menu } from "@/components/ui/Menu";
import { Chip, EmptyState, Spinner } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/Sheet";
import { toast } from "@/components/ui/Toast";

type StatusFilter = "all" | ReadingStatus | "favorites";
type Sort = "added" | "opened" | "title" | "year";
const SORTS: { value: Sort; label: string }[] = [
  { value: "added", label: "Recently added" },
  { value: "opened", label: "Recently opened" },
  { value: "title", label: "Title" },
  { value: "year", label: "Publication year" },
];

function LibraryInner() {
  const params = useSearchParams();
  const router = useRouter();
  const papers = usePapers();
  const tags = useTags();
  const tagMap = usePaperTagMap();
  const collections = useCollections();
  const colMap = useCollectionMap();
  const counts = useAnnotationCounts();

  const status = (params.get("status") as StatusFilter) || "all";
  const tagId = params.get("tag");
  const collectionId = params.get("collection");
  const [sort, setSort] = useState<Sort>("added");
  const [filter, setFilter] = useState("");
  const [colSheet, setColSheet] = useState<{ id?: string; name: string; description: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);

  const setParam = (key: string, value: string | null) => {
    const q = new URLSearchParams(params.toString());
    if (value) q.set(key, value);
    else q.delete(key);
    router.replace(`${routes.library}${q.size ? `?${q}` : ""}`, { scroll: false });
  };

  const collection = collections?.find((c) => c.id === collectionId) ?? null;
  const tagNames = useMemo(() => new Map((tags ?? []).map((t) => [t.id, t.name])), [tags]);

  const list = useMemo(() => {
    if (!papers) return null;
    const f = normalizeTitle(filter);
    const out = papers.filter((p) => {
      if (status === "favorites" && !p.is_favorite) return false;
      if (status !== "all" && status !== "favorites" && p.reading_status !== status) return false;
      if (tagId && !tagMap?.get(p.id)?.includes(tagId)) return false;
      if (collectionId && !colMap?.get(collectionId)?.has(p.id)) return false;
      if (f && !normalizeTitle(`${p.title} ${p.authors.join(" ")} ${p.publication ?? ""}`).includes(f)) return false;
      return true;
    });
    const cmp: Record<Sort, (a: (typeof out)[0], b: (typeof out)[0]) => number> = {
      added: (a, b) => b.created_at.localeCompare(a.created_at),
      opened: (a, b) => (b.last_opened_at ?? "").localeCompare(a.last_opened_at ?? ""),
      title: (a, b) => a.title.localeCompare(b.title),
      year: (a, b) => (b.publication_date ?? "").localeCompare(a.publication_date ?? ""),
    };
    return out.sort(cmp[sort]);
  }, [papers, status, tagId, collectionId, tagMap, colMap, filter, sort]);

  const statusChips: { value: StatusFilter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "queue", label: "To read" },
    { value: "reading", label: "Reading" },
    { value: "completed", label: "Finished" },
    { value: "favorites", label: "Favourites" },
  ];

  return (
    <div className="mx-auto max-w-4xl px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-12 sm:px-8 sm:pt-10">
      <header className="mb-5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          {collection ? (
            <>
              <Link href={routes.library} className="text-[13px] text-ink-3 hover:text-ink">
                Library /
              </Link>
              <h1 className="mt-0.5 flex items-center gap-2 font-serif text-[2rem] leading-tight font-medium tracking-tight">
                <FolderOpen size={24} className="shrink-0 text-ink-3" />
                <span className="truncate">{collection.name}</span>
              </h1>
              {collection.description && <p className="mt-1 text-sm text-ink-2">{collection.description}</p>}
            </>
          ) : (
            <h1 className="font-serif text-[2rem] leading-tight font-medium tracking-tight">Library</h1>
          )}
          <p className="mt-1 text-[13px] text-ink-3">
            {list ? `${list.length} ${list.length === 1 ? "paper" : "papers"}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Menu
            trigger={(p) => (
              <IconButton label="Sort" {...p}>
                <ArrowDownUp size={18} />
              </IconButton>
            )}
            items={SORTS.map((s) => ({ label: s.label, checked: sort === s.value, onSelect: () => setSort(s.value) }))}
          />
          {collection && (
            <Menu
              trigger={(p) => (
                <IconButton label="Collection options" {...p}>
                  <MoreHorizontal size={19} />
                </IconButton>
              )}
              items={[
                {
                  label: "Rename",
                  icon: <Pencil size={15} />,
                  onSelect: () => setColSheet({ id: collection.id, name: collection.name, description: collection.description ?? "" }),
                },
                { label: "Delete collection", icon: <Trash2 size={15} />, danger: true, onSelect: () => setConfirmDel(true) },
              ]}
            />
          )}
        </div>
      </header>

      <div className="relative mb-4">
        <Search size={16} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" />
        <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by title, author or venue" className="pl-10" />
      </div>

      <div className="no-scrollbar -mx-5 mb-3 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0">
        {statusChips.map((c) => (
          <Chip key={c.value} active={status === c.value} onClick={() => setParam("status", c.value === "all" ? null : c.value)}>
            {c.value === "favorites" && <Star size={13} />} {c.label}
          </Chip>
        ))}
      </div>

      {!collection && (
        <div className="no-scrollbar -mx-5 mb-3 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0">
          {collections?.map((c) => (
            <Chip key={c.id} onClick={() => setParam("collection", c.id)}>
              <FolderOpen size={13} /> {c.name}
              <span className="text-ink-3">{c.count}</span>
            </Chip>
          ))}
          <Chip onClick={() => setColSheet({ name: "", description: "" })} className="border-dashed">
            <FolderPlus size={13} /> New collection
          </Chip>
        </div>
      )}

      {!!tags?.length && (
        <div className="no-scrollbar -mx-5 mb-4 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0">
          {tags.map((t) => (
            <Chip key={t.id} active={tagId === t.id} onClick={() => setParam("tag", tagId === t.id ? null : t.id)} className="h-7 text-[12px]">
              #{t.name}
              {tagId === t.id && <X size={12} />}
            </Chip>
          ))}
        </div>
      )}

      {!list ? (
        <div className="grid h-40 place-items-center">
          <Spinner />
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={<Library size={24} />}
          title={papers?.length ? "Nothing here" : "Your library is empty"}
          action={
            !papers?.length && (
              <Link href={routes.add} className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-ink">
                <Plus size={16} /> Add a paper
              </Link>
            )
          }
        >
          {papers?.length
            ? collection
              ? "Add papers to this collection from a paper's page."
              : "No papers match these filters."
            : "Papers you save will appear here."}
        </EmptyState>
      ) : (
        <div className="-mx-3 divide-y divide-line/70 sm:mx-0">
          {list.map((p) => (
            <PaperRow
              key={p.id}
              paper={p}
              counts={counts?.get(p.id)}
              tags={(tagMap?.get(p.id) ?? []).map((id) => tagNames.get(id)!).filter(Boolean)}
            />
          ))}
        </div>
      )}

      <Sheet
        open={!!colSheet}
        onClose={() => setColSheet(null)}
        title={colSheet?.id ? "Edit collection" : "New collection"}
        size="sm"
        footer={
          <div className="flex justify-end">
            <Button
              variant="primary"
              onClick={async () => {
                if (!colSheet?.name.trim()) return;
                if (colSheet.id) await updateCollection(colSheet.id, { name: colSheet.name.trim(), description: colSheet.description.trim() || null });
                else await createCollection(colSheet.name, colSheet.description);
                setColSheet(null);
              }}
            >
              Save
            </Button>
          </div>
        }
      >
        {colSheet && (
          <div className="space-y-4">
            <p className="text-sm text-ink-2">Collections hold papers by topic, project or category. Add papers from their detail page.</p>
            <Field label="Name">
              <Input autoFocus value={colSheet.name} onChange={(e) => setColSheet({ ...colSheet, name: e.target.value })} />
            </Field>
            <Field label="Description">
              <Textarea rows={2} value={colSheet.description} onChange={(e) => setColSheet({ ...colSheet, description: e.target.value })} />
            </Field>
          </div>
        )}
      </Sheet>

      <Sheet
        open={confirmDel}
        onClose={() => setConfirmDel(false)}
        title="Delete collection?"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDel(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              className="bg-danger text-white"
              onClick={async () => {
                if (collectionId) await deleteCollection(collectionId);
                setConfirmDel(false);
                toast("Collection deleted");
                router.replace(routes.library);
              }}
            >
              Delete
            </Button>
          </div>
        }
      >
        <p className="text-sm text-ink-2">The papers stay in your library. Only the grouping is removed.</p>
      </Sheet>
    </div>
  );
}

export default function LibraryPage() {
  return (
    <Suspense fallback={<div className="grid h-60 place-items-center"><Spinner /></div>}>
      <LibraryInner />
    </Suspense>
  );
}
