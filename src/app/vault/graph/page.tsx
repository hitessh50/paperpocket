"use client";
import Link from "next/link";
import { Suspense, useCallback, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Crosshair, X } from "lucide-react";
import { getOrCreateByTitle } from "@/lib/data/vault";
import { routes } from "@/lib/nav";
import { GraphCanvas } from "@/components/vault/GraphCanvas";
import { useVault } from "@/components/vault/useVault";
import { Button } from "@/components/ui/Button";
import { Chip, Spinner } from "@/components/ui/misc";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const KIND_LABEL = { note: "Note", paper: "Paper", tag: "Tag", missing: "Not created yet" } as const;

function GraphScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const focus = params.get("focus");
  const vault = useVault();
  const [papers, setPapers] = useState(true);
  const [tags, setTags] = useState(false);
  const [orphans, setOrphans] = useState(true);
  const [depth, setDepth] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);

  const graph = useMemo(
    () => (vault ? vault.index.graph({ papers, tags, orphans, focus, depth }) : null),
    [vault, papers, tags, orphans, focus, depth],
  );
  const sel = graph?.nodes.find((n) => n.id === selected) ?? null;
  const focusLabel = focus ? (vault?.notes.find((n) => n.id === focus)?.title ?? vault?.papers.find((p) => p.id === focus)?.title) : null;
  const onSelect = useCallback((id: string | null) => setSelected(id), []);

  const open = async () => {
    if (!sel) return;
    if (sel.kind === "note") router.push(routes.vaultNote(sel.id));
    else if (sel.kind === "paper") router.push(routes.paper(sel.id));
    else if (sel.kind === "tag") router.push(`/vault?tag=${encodeURIComponent(sel.label.slice(1))}`);
    else router.push(routes.vaultNote((await getOrCreateByTitle(sel.label)).id));
  };

  const counts = graph
    ? {
        notes: graph.nodes.filter((n) => n.kind === "note").length,
        papers: graph.nodes.filter((n) => n.kind === "paper").length,
        links: graph.edges.length,
      }
    : null;

  return (
    <div className="fixed inset-x-0 top-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-10 flex flex-col bg-bg md:bottom-0 md:left-60">
      <div className="px-4 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-8 sm:pt-6">
        <div className="mb-2 flex items-center gap-1">
          <Link
            href={focus ? routes.vaultNote(focus) : routes.vault}
            aria-label="Back"
            className="-ml-2 grid h-10 w-10 place-items-center rounded-full text-ink-2 hover:bg-surface-2"
          >
            <ArrowLeft size={20} />
          </Link>
          <h1 className="min-w-0 flex-1 truncate font-serif text-[1.5rem] font-medium tracking-tight">
            {focus ? `Local graph: ${focusLabel ?? ""}` : "Graph"}
          </h1>
        </div>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
          <Chip active={papers} onClick={() => setPapers(!papers)}>
            Papers
          </Chip>
          <Chip active={tags} onClick={() => setTags(!tags)}>
            Tags
          </Chip>
          {!focus && (
            <Chip active={orphans} onClick={() => setOrphans(!orphans)}>
              Unlinked
            </Chip>
          )}
          {focus && (
            <Chip active={depth === 2} onClick={() => setDepth(depth === 1 ? 2 : 1)}>
              2 steps away
            </Chip>
          )}
          {focus && (
            <Chip onClick={() => router.replace(routes.vaultGraph())}>
              <X size={13} /> Whole vault
            </Chip>
          )}
        </div>
        {counts && (
          <p className="pb-2 text-[12px] text-ink-3" data-testid="graph-counts">
            {plural(counts.notes, "note")} · {plural(counts.papers, "paper")} · {plural(counts.links, "link")}
          </p>
        )}
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden border-t border-line bg-surface/60">
        {!graph ? (
          <div className="grid h-full place-items-center">
            <Spinner />
          </div>
        ) : graph.nodes.length === 0 ? (
          <p className="grid h-full place-items-center px-8 text-center text-[14px] text-ink-3">
            Nothing to show yet. Write notes and link them with [[double brackets]].
          </p>
        ) : (
          <GraphCanvas nodes={graph.nodes} edges={graph.edges} focus={focus} selected={selected} onSelect={onSelect} />
        )}

        {/* Screen-reader / keyboard list of the same nodes */}
        <ul className="sr-only" aria-label="Nodes">
          {graph?.nodes.map((n) => (
            <li key={n.id}>
              <button data-testid="graph-node" data-kind={n.kind} onClick={() => setSelected(n.id)}>
                {n.label}
              </button>
            </li>
          ))}
        </ul>

        {sel && (
          <div
            className="animate-fade-up absolute inset-x-3 bottom-3 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-surface p-3 shadow-pop"
            data-testid="graph-card"
          >
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium tracking-wide text-ink-3 uppercase">
                {KIND_LABEL[sel.kind]} · {sel.degree} link{sel.degree === 1 ? "" : "s"}
              </p>
              <p className="line-clamp-2 text-[14.5px] font-medium text-ink">{sel.label}</p>
            </div>
            {(sel.kind === "note" || sel.kind === "paper") && sel.id !== focus && (
              <button
                aria-label="Local graph"
                title="Local graph"
                onClick={() => {
                  setSelected(null);
                  router.push(routes.vaultGraph(sel.id));
                }}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-surface-2"
              >
                <Crosshair size={17} />
              </button>
            )}
            <Button variant="primary" size="sm" onClick={open}>
              {sel.kind === "missing" ? "Create" : "Open"} <ArrowRight size={14} />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function GraphPage() {
  return (
    <Suspense
      fallback={
        <div className="grid h-60 place-items-center">
          <Spinner />
        </div>
      }
    >
      <GraphScreen />
    </Suspense>
  );
}
