"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, BookOpen, Link2, MoreHorizontal, Network, PenLine, Pin, PinOff, Trash2 } from "lucide-react";
import { db } from "@/lib/db/local";
import { deleteVaultNote, linkMentionIn, renameVaultNote, saveVaultContent, setVaultPinned } from "@/lib/data/vault";
import { hasUnlinkedMention } from "@/lib/vault/links";
import { relativeDate } from "@/lib/format";
import { routes } from "@/lib/nav";
import { useLiveQuery } from "dexie-react-hooks";
import { MarkdownEditor } from "@/components/vault/MarkdownEditor";
import { MarkdownView } from "@/components/vault/MarkdownView";
import { useVault } from "@/components/vault/useVault";
import { Menu } from "@/components/ui/Menu";
import { Spinner } from "@/components/ui/misc";
import { toast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";
import type { VaultNote } from "@/lib/types";

function NoteScreen({ id, heading }: { id: string; heading: string | null }) {
  const vault = useVault();
  const note = useLiveQuery(async () => (await db().vault_notes.get(id)) ?? null, [id]);
  if (note === null || note?.deleted_at) return <Missing />;
  if (note === undefined || !vault) {
    return (
      <div className="grid h-60 place-items-center">
        <Spinner />
      </div>
    );
  }
  return <NoteEditor note={note} vault={vault} heading={heading} />;
}

function NoteEditor({
  note,
  vault,
  heading,
}: {
  note: VaultNote;
  vault: NonNullable<ReturnType<typeof useVault>>;
  heading: string | null;
}) {
  const id = note.id;
  const router = useRouter();
  const [text, setText] = useState(note.content);
  const [title, setTitle] = useState(note.title);
  const [mode, setMode] = useState<"edit" | "read">(note.content.trim() ? "read" : "edit");
  const [typing, setTyping] = useState(false);
  const [seen, setSeen] = useState({ content: note.content, title: note.title });
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The note changed elsewhere (renamed links, another device) while we're not typing: take it.
  if (note.content !== seen.content || note.title !== seen.title) {
    setSeen({ content: note.content, title: note.title });
    if (!typing && note.content !== seen.content) setText(note.content);
    if (note.title !== seen.title) setTitle(note.title);
  }

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const v = pending.current;
    pending.current = null;
    if (v !== null) await saveVaultContent(id, v);
    setTyping(false);
  }, [id]);

  useEffect(() => {
    const onHide = () => void flush();
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onHide);
      void flush();
    };
  }, [flush]);

  const change = (v: string) => {
    setText(v);
    setTyping(true);
    pending.current = v;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 400);
  };

  const commitTitle = async () => {
    if (title.trim() === note.title) return;
    const used = await renameVaultNote(id, title);
    setTitle(used);
    if (used !== title.trim()) toast(`A note with that name exists, so it's called “${used}”`);
  };

  const backlinks = useMemo(() => vault.index.backlinks(id), [vault, id]);
  const unlinked = useMemo(() => {
    const linked = new Set(backlinks.map((b) => b.noteId));
    return vault.notes.filter((n) => n.id !== id && !linked.has(n.id) && hasUnlinkedMention(n.content, note.title));
  }, [vault, note, backlinks, id]);
  const noteById = useMemo(() => new Map(vault.notes.map((n) => [n.id, n])), [vault]);

  return (
    <div className="mx-auto max-w-3xl px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-12 sm:px-8 sm:pt-8">
      <div className="mb-3 flex items-center gap-1">
        <Link href={routes.vault} aria-label="Back to vault" className="-ml-2 grid h-10 w-10 place-items-center rounded-full text-ink-2 hover:bg-surface-2">
          <ArrowLeft size={20} />
        </Link>
        <span className="flex-1 truncate text-[12.5px] text-ink-3">
          {note.day ? "Daily note" : "Note"} · edited {relativeDate(note.updated_at)}
        </span>
        <button
          onClick={async () => {
            await flush();
            setMode(mode === "edit" ? "read" : "edit");
          }}
          className="flex h-9 items-center gap-1.5 rounded-full bg-surface-2 px-3.5 text-[13px] font-medium text-ink hover:bg-surface-3"
          data-testid="vault-mode"
        >
          {mode === "edit" ? <BookOpen size={15} /> : <PenLine size={15} />}
          {mode === "edit" ? "Read" : "Edit"}
        </button>
        <Menu
          trigger={(p) => (
            <button {...p} aria-label="Note options" className="grid h-10 w-10 place-items-center rounded-full text-ink-2 hover:bg-surface-2">
              <MoreHorizontal size={19} />
            </button>
          )}
          items={[
            {
              label: note.pinned ? "Unpin" : "Pin to top",
              icon: note.pinned ? <PinOff size={16} /> : <Pin size={16} />,
              onSelect: () => setVaultPinned(id, !note.pinned),
            },
            { label: "Local graph", icon: <Network size={16} />, onSelect: () => router.push(routes.vaultGraph(id)) },
            "divider",
            {
              label: "Delete note",
              icon: <Trash2 size={16} />,
              danger: true,
              onSelect: async () => {
                pending.current = null;
                await deleteVaultNote(id);
                toast("Note deleted");
                router.replace(routes.vault);
              },
            },
          ]}
        />
      </div>

      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={commitTitle}
        onFocus={(e) => /^Untitled( \d+)?$/.test(e.currentTarget.value) && e.currentTarget.select()}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        aria-label="Title"
        className="vault-title mb-4 w-full bg-transparent font-serif text-[1.9rem] leading-tight font-medium tracking-tight text-ink outline-none placeholder:text-ink-3"
        placeholder="Untitled"
        data-testid="vault-title"
      />

      {mode === "edit" ? (
        <MarkdownEditor value={text} onChange={change} notes={vault.notes} papers={vault.papers} selfId={id} />
      ) : (
        <MarkdownView md={text} index={vault.index} onChange={change} scrollTo={heading} />
      )}

      {/* Backlinks */}
      <section className="mt-12 border-t border-line pt-5" data-testid="backlinks">
        <h2 className="mb-3 flex items-center gap-2 text-[13px] font-semibold tracking-wide text-ink-2 uppercase">
          <Link2 size={15} /> Linked mentions <span className="font-normal text-ink-3">{backlinks.length}</span>
        </h2>
        {backlinks.length === 0 ? (
          <p className="text-[13.5px] text-ink-3">No notes link here yet. Link to this note from another with [[{note.title}]].</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {backlinks.map((b) => (
              <li key={b.noteId}>
                <Link href={routes.vaultNote(b.noteId)} className="block rounded-xl border border-line bg-surface p-3 hover:border-line-strong">
                  <span className="text-[14.5px] font-medium text-ink">{noteById.get(b.noteId)?.title}</span>
                  {b.contexts.slice(0, 2).map((c, i) => (
                    <span key={i} className="mt-1 line-clamp-2 block text-[13px] text-ink-3">
                      {c}
                    </span>
                  ))}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {unlinked.length > 0 && (
          <>
            <h2 className="mt-6 mb-3 text-[13px] font-semibold tracking-wide text-ink-2 uppercase">
              Unlinked mentions <span className="font-normal text-ink-3">{unlinked.length}</span>
            </h2>
            <ul className="flex flex-col gap-2" data-testid="unlinked">
              {unlinked.map((n) => (
                <li key={n.id} className="flex items-center gap-3 rounded-xl border border-dashed border-line p-3">
                  <Link href={routes.vaultNote(n.id)} className="min-w-0 flex-1 truncate text-[14px] text-ink">
                    {n.title}
                  </Link>
                  <button
                    onClick={async () => {
                      await linkMentionIn(n.id, note.title);
                      toast("Linked");
                    }}
                    className={cn("shrink-0 rounded-lg px-2.5 py-1 text-[13px] font-medium text-accent hover:bg-accent-soft")}
                  >
                    Link
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

function Missing() {
  return (
    <div className="mx-auto max-w-md px-6 py-16 text-center">
      <p className="mb-4 text-ink-2">This note doesn&apos;t exist anymore.</p>
      <Link href={routes.vault} className="font-medium text-accent">
        Back to the vault
      </Link>
    </div>
  );
}

function Inner() {
  const params = useSearchParams();
  const id = params.get("id");
  if (!id) return <Missing />;
  return <NoteScreen key={id} id={id} heading={params.get("h")} />;
}

export default function VaultNotePage() {
  return (
    <Suspense
      fallback={
        <div className="grid h-60 place-items-center">
          <Spinner />
        </div>
      }
    >
      <Inner />
    </Suspense>
  );
}
