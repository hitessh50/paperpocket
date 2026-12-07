"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDownUp,
  ChevronRight,
  Folder,
  FolderInput,
  FolderPlus,
  FolderSymlink,
  Library,
  ListPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  createCollection,
  deleteCollection,
  folderAndDescendants,
  folderPath,
  moveCollection,
  setPaperInCollection,
  updateCollection,
} from "@/lib/data/collections";
import {
  useAnnotationCounts,
  useCollectionMap,
  useCollections,
  usePaperTagMap,
  usePapers,
  useTags,
} from "@/lib/data/hooks";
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
import { cn } from "@/components/ui/cn";
import { CollectionPicker } from "@/components/paper/CollectionPicker";
import { useFolderTree } from "@/components/folders/FolderTree";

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
  const [colSheet, setColSheet] = useState<{
    id?: string;
    parentId?: string | null;
    name: string;
    description: string;
  } | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [filing, setFiling] = useState<string | null>(null); // paper id being put in folders
  const [moving, setMoving] = useState(false);
  const [adding, setAdding] = useState(false);

  const setParam = (key: string, value: string | null) => {
    const q = new URLSearchParams(params.toString());
    if (value) q.set(key, value);
    else q.delete(key);
    router.replace(`${routes.library}${q.size ? `?${q}` : ""}`, {
      scroll: false,
    });
  };

  const collection = collections?.find((c) => c.id === collectionId) ?? null;
  const path = useMemo(
    () =>
      collection && collections ? folderPath(collections, collection.id) : [],
    [collection, collections],
  );
  const subfolders = useMemo(
    () =>
      (collections ?? []).filter(
        (c) =>
          (c.parent_id ?? null) === (collection?.id ?? null) ||
          (!collection &&
            c.parent_id &&
            !collections?.some((x) => x.id === c.parent_id)),
      ),
    [collections, collection],
  );
  const childCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of collections ?? [])
      if (c.parent_id) m.set(c.parent_id, (m.get(c.parent_id) ?? 0) + 1);
    return m;
  }, [collections]);
  const foldersOf = useMemo(() => {
    const names = new Map((collections ?? []).map((c) => [c.id, c.name]));
    const m = new Map<string, string[]>();
    for (const [cid, pids] of colMap ?? []) {
      const n = names.get(cid);
      if (!n) continue;
      for (const pid of pids) m.set(pid, [...(m.get(pid) ?? []), n]);
    }
    return m;
  }, [collections, colMap]);
  const tagNames = useMemo(
    () => new Map((tags ?? []).map((t) => [t.id, t.name])),
    [tags],
  );

  const list = useMemo(() => {
    if (!papers) return null;
    const f = normalizeTitle(filter);
    const out = papers.filter((p) => {
      if (status === "favorites" && !p.is_favorite) return false;
      if (
        status !== "all" &&
        status !== "favorites" &&
        p.reading_status !== status
      )
        return false;
      if (tagId && !tagMap?.get(p.id)?.includes(tagId)) return false;
      if (collectionId && !colMap?.get(collectionId)?.has(p.id)) return false;
      if (
        f &&
        !normalizeTitle(
          `${p.title} ${p.authors.join(" ")} ${p.publication ?? ""}`,
        ).includes(f)
      )
        return false;
      return true;
    });
    const cmp: Record<
      Sort,
      (a: (typeof out)[0], b: (typeof out)[0]) => number
    > = {
      added: (a, b) => b.created_at.localeCompare(a.created_at),
      opened: (a, b) =>
        (b.last_opened_at ?? "").localeCompare(a.last_opened_at ?? ""),
      title: (a, b) => a.title.localeCompare(b.title),
      year: (a, b) =>
        (b.publication_date ?? "").localeCompare(a.publication_date ?? ""),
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
              <nav
                aria-label="Folder path"
                className="flex flex-wrap items-center gap-1 text-[13px] text-ink-3"
              >
                <Link href={routes.library} className="hover:text-ink">
                  Library
                </Link>
                {path.slice(0, -1).map((f) => (
                  <span key={f.id} className="flex items-center gap-1">
                    <ChevronRight size={13} />
                    <Link
                      href={routes.collection(f.id)}
                      className="hover:text-ink"
                    >
                      {f.name}
                    </Link>
                  </span>
                ))}
              </nav>
              <h1 className="mt-0.5 flex items-center gap-2 font-serif text-[2rem] leading-tight font-medium tracking-tight">
                <Folder
                  size={24}
                  className="shrink-0 fill-accent/15 text-accent"
                />
                <span className="truncate">{collection.name}</span>
              </h1>
              {collection.description && (
                <p className="mt-1 text-sm text-ink-2">
                  {collection.description}
                </p>
              )}
            </>
          ) : (
            <h1 className="font-serif text-[2rem] leading-tight font-medium tracking-tight">
              Library
            </h1>
          )}
          <p className="mt-1 text-[13px] text-ink-3">
            {list
              ? `${list.length} ${list.length === 1 ? "paper" : "papers"}`
              : ""}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Menu
            trigger={(p) => (
              <IconButton label="Sort" {...p}>
                <ArrowDownUp size={18} />
              </IconButton>
            )}
            items={SORTS.map((s) => ({
              label: s.label,
              checked: sort === s.value,
              onSelect: () => setSort(s.value),
            }))}
          />
          {collection && (
            <Menu
              trigger={(p) => (
                <IconButton label="Folder options" {...p}>
                  <MoreHorizontal size={19} />
                </IconButton>
              )}
              items={[
                {
                  label: "Add papers here",
                  icon: <ListPlus size={15} />,
                  onSelect: () => setAdding(true),
                },
                {
                  label: "New folder inside",
                  icon: <FolderPlus size={15} />,
                  onSelect: () =>
                    setColSheet({
                      parentId: collection.id,
                      name: "",
                      description: "",
                    }),
                },
                {
                  label: "Rename",
                  icon: <Pencil size={15} />,
                  onSelect: () =>
                    setColSheet({
                      id: collection.id,
                      name: collection.name,
                      description: collection.description ?? "",
                    }),
                },
                {
                  label: "Move to…",
                  icon: <FolderSymlink size={15} />,
                  onSelect: () => setMoving(true),
                },
                "divider",
                {
                  label: "Delete folder",
                  icon: <Trash2 size={15} />,
                  danger: true,
                  onSelect: () => setConfirmDel(true),
                },
              ]}
            />
          )}
        </div>
      </header>

      <div className="relative mb-4">
        <Search
          size={16}
          className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3"
        />
        <Input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter by title, author or venue"
          className="pl-10"
        />
      </div>

      <div className="no-scrollbar -mx-5 mb-3 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0">
        {statusChips.map((c) => (
          <Chip
            key={c.value}
            active={status === c.value}
            onClick={() =>
              setParam("status", c.value === "all" ? null : c.value)
            }
          >
            {c.value === "favorites" && <Star size={13} />} {c.label}
          </Chip>
        ))}
      </div>

      {!filter && (
        <section className="mb-6">
          <div className="mb-2.5 flex items-baseline justify-between">
            <h2 className="text-[12px] font-semibold tracking-[0.12em] text-ink-3 uppercase">
              {collection ? "Folders inside" : "Folders"}
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {subfolders.map((c) => {
              const kids = childCount.get(c.id) ?? 0;
              return (
                <Link
                  key={c.id}
                  href={routes.collection(c.id)}
                  className="group flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3 transition-all hover:border-line-strong hover:shadow-card active:scale-[0.98]"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                    <Folder size={19} className="fill-accent/20" />
                  </span>
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-[14.5px] leading-snug font-medium break-words text-ink">
                      {c.name}
                    </span>
                    <span className="block truncate text-[12px] text-ink-3">
                      {c.count} {c.count === 1 ? "paper" : "papers"}
                      {kids
                        ? ` · ${kids} ${kids === 1 ? "folder" : "folders"}`
                        : ""}
                    </span>
                  </span>
                </Link>
              );
            })}
            <button
              onClick={() =>
                setColSheet({
                  parentId: collection?.id ?? null,
                  name: "",
                  description: "",
                })
              }
              className="flex items-center gap-3 rounded-2xl border border-dashed border-line-strong px-3.5 py-3 text-left text-ink-3 transition-colors hover:border-accent/50 hover:text-accent"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface-2">
                <FolderPlus size={19} />
              </span>
              <span className="text-[14px] font-medium">New folder</span>
            </button>
          </div>
        </section>
      )}

      {!!tags?.length && (
        <div className="no-scrollbar -mx-5 mb-4 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0">
          {tags.map((t) => (
            <Chip
              key={t.id}
              active={tagId === t.id}
              onClick={() => setParam("tag", tagId === t.id ? null : t.id)}
              className="h-7 text-[12px]"
            >
              #{t.name}
              {tagId === t.id && <X size={12} />}
            </Chip>
          ))}
        </div>
      )}

      {!!list?.length && (
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-[12px] font-semibold tracking-[0.12em] text-ink-3 uppercase">
            {collection ? "Papers in this folder" : filter ? "Matching papers" : "All papers"}
          </h2>
          {collection && (
            <button
              onClick={() => setAdding(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-accent hover:bg-accent-soft"
            >
              <ListPlus size={15} /> Add papers
            </button>
          )}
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
              <Link
                href={routes.add}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-ink"
              >
                <Plus size={16} /> Add a paper
              </Link>
            )
          }
        >
          {collection && !!papers?.length && (
            <span className="mb-3 block">
              <Button variant="primary" onClick={() => setAdding(true)}>
                <ListPlus size={16} /> Add papers here
              </Button>
            </span>
          )}
          {papers?.length
            ? collection
              ? "This folder is empty. Use “Add papers here”, or the folder button on any paper."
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
              tags={(tagMap?.get(p.id) ?? [])
                .map((id) => tagNames.get(id)!)
                .filter(Boolean)}
              folders={collection ? undefined : foldersOf.get(p.id)}
              action={
                <IconButton
                  label="Put in folders"
                  onClick={() => setFiling(p.id)}
                  className="text-ink-3"
                >
                  <FolderInput size={18} />
                </IconButton>
              }
            />
          ))}
        </div>
      )}

      <Sheet
        open={!!colSheet}
        onClose={() => setColSheet(null)}
        title={
          colSheet?.id
            ? "Rename folder"
            : colSheet?.parentId
              ? "New folder inside"
              : "New folder"
        }
        size="sm"
        footer={
          <div className="flex justify-end">
            <Button
              variant="primary"
              onClick={async () => {
                if (!colSheet?.name.trim()) return;
                if (colSheet.id)
                  await updateCollection(colSheet.id, {
                    name: colSheet.name.trim(),
                    description: colSheet.description.trim() || null,
                  });
                else
                  await createCollection(
                    colSheet.name,
                    colSheet.description,
                    colSheet.parentId ?? null,
                  );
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
            {!colSheet.id && (
              <p className="text-sm text-ink-2">
                {colSheet.parentId
                  ? `Inside “${collections?.find((c) => c.id === colSheet.parentId)?.name ?? ""}”.`
                  : "A folder for a topic, project or anything you like. Folders can hold other folders."}
              </p>
            )}
            <Field label="Name">
              <Input
                autoFocus
                value={colSheet.name}
                onChange={(e) =>
                  setColSheet({ ...colSheet, name: e.target.value })
                }
              />
            </Field>
            <Field label="Description (optional)">
              <Textarea
                rows={2}
                value={colSheet.description}
                onChange={(e) =>
                  setColSheet({ ...colSheet, description: e.target.value })
                }
              />
            </Field>
          </div>
        )}
      </Sheet>

      <Sheet
        open={confirmDel}
        onClose={() => setConfirmDel(false)}
        title="Delete this folder?"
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
                toast("Folder deleted");
                router.replace(
                  collection?.parent_id
                    ? routes.collection(collection.parent_id)
                    : routes.library,
                );
              }}
            >
              Delete
            </Button>
          </div>
        }
      >
        <p className="text-sm text-ink-2">
          The papers stay in your library. Folders inside it move up one level.
        </p>
      </Sheet>

      {filing && (
        <CollectionPicker
          paperId={filing}
          open
          onClose={() => setFiling(null)}
        />
      )}

      {collection && (
        <MoveFolderSheet
          open={moving}
          onClose={() => setMoving(false)}
          folderId={collection.id}
        />
      )}

      {collection && (
        <AddPapersSheet
          open={adding}
          onClose={() => setAdding(false)}
          folderId={collection.id}
          folderName={collection.name}
        />
      )}
    </div>
  );
}

/** Choose a new place for a folder. */
function MoveFolderSheet({
  open,
  onClose,
  folderId,
}: {
  open: boolean;
  onClose: () => void;
  folderId: string;
}) {
  const tree = useFolderTree();
  const all = tree?.map((t) => t.folder) ?? [];
  const blocked = folderAndDescendants(all, folderId);
  const current = all.find((f) => f.id === folderId)?.parent_id ?? null;
  async function move(to: string | null) {
    try {
      await moveCollection(folderId, to);
      toast("Folder moved");
      onClose();
    } catch (e) {
      toast((e as Error).message, { tone: "error" });
    }
  }
  const row = (
    key: string,
    label: ReactNode,
    to: string | null,
    depth: number,
  ) => (
    <button
      key={key}
      onClick={() => move(to)}
      disabled={to === current}
      style={{ paddingLeft: 12 + depth * 22 }}
      className="flex w-full items-center gap-3 rounded-xl py-2.5 pr-3 text-left text-[15px] hover:bg-surface-2 disabled:opacity-45"
    >
      {label}
      {to === current && (
        <span className="ml-auto text-xs text-ink-3">here now</span>
      )}
    </button>
  );
  return (
    <Sheet open={open} onClose={onClose} title="Move folder to…" size="sm">
      <div className="space-y-0.5">
        {row(
          "top",
          <>
            <Library size={16} className="text-ink-3" /> Library (top level)
          </>,
          null,
          0,
        )}
        {tree
          ?.filter((t) => !blocked.has(t.folder.id))
          .map((t) =>
            row(
              t.folder.id,
              <>
                <Folder size={16} className="text-ink-3" /> {t.folder.name}
              </>,
              t.folder.id,
              t.depth + 1,
            ),
          )}
      </div>
    </Sheet>
  );
}

/** Tick papers from the library to put them in a folder. */
function AddPapersSheet({
  open,
  onClose,
  folderId,
  folderName,
}: {
  open: boolean;
  onClose: () => void;
  folderId: string;
  folderName: string;
}) {
  const papers = usePapers();
  const colMap = useCollectionMap();
  const [q, setQ] = useState("");
  const inFolder = colMap?.get(folderId) ?? new Set<string>();
  const f = normalizeTitle(q);
  const list = (papers ?? []).filter(
    (p) =>
      !f || normalizeTitle(`${p.title} ${p.authors.join(" ")}`).includes(f),
  );
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Add papers to “${folderName}”`}
      footer={
        <div className="flex justify-end">
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <div className="relative mb-3">
        <Search
          size={16}
          className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3"
        />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a paper"
          className="pl-10"
        />
      </div>
      <div className="space-y-0.5">
        {list.map((p) => {
          const on = inFolder.has(p.id);
          return (
            <button
              key={p.id}
              onClick={() => setPaperInCollection(folderId, p.id, !on)}
              aria-pressed={on}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left",
                on ? "bg-accent-soft" : "hover:bg-surface-2",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border",
                  on
                    ? "border-accent bg-accent text-accent-ink"
                    : "border-line-strong",
                )}
              >
                {on && <span className="text-[12px] leading-none">✓</span>}
              </span>
              <span className="min-w-0">
                <span className="line-clamp-2 font-serif text-[15px] leading-snug text-ink">
                  {p.title}
                </span>
                <span className="block truncate text-[12px] text-ink-3">
                  {p.authors.slice(0, 2).join(", ")}
                </span>
              </span>
            </button>
          );
        })}
        {!list.length && (
          <p className="px-3 py-6 text-center text-sm text-ink-3">
            No papers match.
          </p>
        )}
      </div>
    </Sheet>
  );
}

export default function LibraryPage() {
  return (
    <Suspense
      fallback={
        <div className="grid h-60 place-items-center">
          <Spinner />
        </div>
      }
    >
      <LibraryInner />
    </Suspense>
  );
}
