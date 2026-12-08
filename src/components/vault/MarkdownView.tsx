"use client";
import { useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { getOrCreateByTitle } from "@/lib/data/vault";
import { renderMarkdown, toggleTask } from "@/lib/vault/markdown";
import { maskCode } from "@/lib/vault/links";
import type { VaultIndex } from "@/lib/vault/index";
import { routes } from "@/lib/nav";

/** Reading view: rendered Markdown where links, tags and checkboxes work. */
export function MarkdownView({
  md,
  index,
  onChange,
  scrollTo,
}: {
  md: string;
  index: VaultIndex;
  onChange?: (md: string) => void;
  scrollTo?: string | null;
}) {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => renderMarkdown(md, index.resolve), [md, index]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.querySelectorAll<HTMLInputElement>("input[type=checkbox]").forEach((box, i) => {
      box.disabled = !onChange;
      box.dataset.task = String(i);
    });
    if (scrollTo) {
      const want = scrollTo.trim().toLowerCase();
      const h = [...root.querySelectorAll("h1,h2,h3,h4,h5,h6")].find((e) => e.textContent?.trim().toLowerCase() === want);
      h?.scrollIntoView({ block: "start" });
    }
  }, [html, onChange, scrollTo]);

  const onClick = async (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    const box = el.closest<HTMLInputElement>("input[type=checkbox]");
    if (box && onChange) {
      e.preventDefault();
      onChange(toggleTask(md, maskCode(md), Number(box.dataset.task)));
      return;
    }
    const a = el.closest<HTMLAnchorElement>("a");
    if (!a) return;
    if (a.classList.contains("wikilink")) {
      e.preventDefault();
      const kind = a.dataset.kind;
      const heading = a.dataset.heading ? `&h=${encodeURIComponent(a.dataset.heading)}` : "";
      if (kind === "paper" && a.dataset.id) router.push(routes.paper(a.dataset.id));
      else if (kind === "note" && a.dataset.id) router.push(`${routes.vaultNote(a.dataset.id)}${heading}`);
      else if (a.dataset.link) {
        const note = await getOrCreateByTitle(a.dataset.link);
        router.push(routes.vaultNote(note.id));
      }
    } else if (a.classList.contains("vault-tag")) {
      e.preventDefault();
      router.push(`/vault?tag=${encodeURIComponent(a.dataset.tag ?? "")}`);
    } else if (a.href && !a.href.startsWith(location.origin)) {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
  };

  if (!md.trim()) return <p className="text-ink-3 italic">This note is empty. Tap Edit to start writing.</p>;
  return (
    <div
      ref={ref}
      onClick={onClick}
      className="prose-note vault-prose"
      data-testid="vault-view"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
