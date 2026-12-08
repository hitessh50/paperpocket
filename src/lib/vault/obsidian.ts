/**
 * Build an Obsidian vault (a folder of Markdown files) from the library.
 * Pure: the caller supplies an HTML→Markdown converter (browser DOM) so this is unit-testable.
 *
 *   PaperPocket/Notes/<title>.md     your vault notes
 *   PaperPocket/Daily/<YYYY-MM-DD>.md daily notes
 *   PaperPocket/Papers/<title>.md    one note per paper: details, notebook, thoughts, highlights, AI answers
 *   PaperPocket/Papers/PDFs/<title>.pdf (optional)
 */
import { buildVaultIndex } from "./index";
import { safeFileName, splitLinkInner } from "./links";
import type { Highlight, Note, Paper, VaultNote } from "../types";

export interface VaultInput {
  papers: Paper[];
  notes: Note[];
  highlights: Highlight[];
  vault: VaultNote[];
  tagsByPaper: Map<string, string[]>;
  /** Paper ids that have a PDF to include (bytes are added by the caller). */
  pdfs?: Set<string>;
}

const ROOT = "PaperPocket";

const yamlStr = (s: string) => JSON.stringify(s);
const tagSafe = (t: string) => t.trim().replace(/\s+/g, "-").replace(/[^\p{L}\p{N}_\-/]/gu, "");

export function buildVaultFiles(input: VaultInput, htmlToMd: (html: string) => string): {
  files: Record<string, string>;
  /** paper id → path where its PDF should go */
  pdfPaths: Map<string, string>;
} {
  const live = <T extends { deleted_at: string | null }>(xs: T[]) => xs.filter((x) => !x.deleted_at);
  const papers = live(input.papers);
  const vault = live(input.vault);
  const index = buildVaultIndex(vault, papers);

  // File names: unique across the whole vault (Obsidian resolves links by file name).
  const used = new Set<string>();
  const nameOf = new Map<string, string>();
  const claim = (id: string, title: string, suffix = "") => {
    let base = safeFileName(title) + suffix;
    let n = 1;
    while (used.has(base.toLowerCase())) base = `${safeFileName(title)}${suffix} ${++n}`;
    used.add(base.toLowerCase());
    nameOf.set(id, base);
  };
  for (const v of vault) claim(v.id, v.title);
  for (const p of papers) claim(p.id, p.title, used.has(safeFileName(p.title).toLowerCase()) ? " (paper)" : "");

  /** Rewrite [[Title]] so it points at the exported file name, keeping what was shown. */
  const relink = (md: string) =>
    md.replace(/(!?)\[\[([^\[\]\n]+?)\]\]/g, (whole, bang: string, inner: string) => {
      const { target, alias, heading } = splitLinkInner(inner);
      const t = index.resolve(target);
      if (!t) return whole;
      const file = nameOf.get(t.id)!;
      if (file === target && !alias) return whole;
      const shown = alias ?? target;
      return `${bang}[[${file}${heading ? `#${heading}` : ""}${shown !== file ? `|${shown}` : ""}]]`;
    });

  const files: Record<string, string> = {};
  for (const v of vault) {
    const folder = v.day ? "Daily" : "Notes";
    const front = [
      "---",
      `created: ${v.created_at}`,
      `updated: ${v.updated_at}`,
      ...(v.pinned ? ["pinned: true"] : []),
      "---",
      "",
    ].join("\n");
    files[`${ROOT}/${folder}/${nameOf.get(v.id)}.md`] = front + relink(v.content) + "\n";
  }

  const pdfPaths = new Map<string, string>();
  const notesBy = new Map<string, Note[]>();
  for (const n of live(input.notes)) if (n.paper_id) notesBy.set(n.paper_id, [...(notesBy.get(n.paper_id) ?? []), n]);
  const hlBy = new Map<string, Highlight[]>();
  for (const h of live(input.highlights)) hlBy.set(h.paper_id, [...(hlBy.get(h.paper_id) ?? []), h]);

  for (const p of papers) {
    const name = nameOf.get(p.id)!;
    const tags = (input.tagsByPaper.get(p.id) ?? []).map(tagSafe).filter(Boolean);
    const lines: string[] = [
      "---",
      `title: ${yamlStr(p.title)}`,
      ...(p.authors.length ? ["authors:", ...p.authors.map((a) => `  - ${yamlStr(a)}`)] : []),
      ...(p.publication ? [`publication: ${yamlStr(p.publication)}`] : []),
      ...(p.publication_date ? [`date: ${yamlStr(p.publication_date)}`] : []),
      ...(p.doi ? [`doi: ${yamlStr(p.doi)}`] : []),
      ...(p.source_url ? [`url: ${yamlStr(p.source_url)}`] : []),
      `status: ${p.reading_status}`,
      ...(tags.length ? ["tags:", ...tags.map((t) => `  - ${t}`)] : []),
      `added: ${p.created_at}`,
      "---",
      "",
      `# ${p.title}`,
      "",
    ];
    if (p.authors.length) lines.push(`*${p.authors.join(", ")}*`, "");
    if (p.abstract) lines.push("## Abstract", "", p.abstract.trim(), "");
    if (input.pdfs?.has(p.id)) {
      const path = `${ROOT}/Papers/PDFs/${name}.pdf`;
      pdfPaths.set(p.id, path);
      lines.push(`![[${name}.pdf]]`, "");
    }
    const ns = (notesBy.get(p.id) ?? []).filter((n) => n.content_text.trim());
    const book = ns.find((n) => n.note_type === "paper");
    if (book) lines.push("## Notebook", "", relink(htmlToMd(book.content)).trim(), "");
    const thoughts = ns.filter((n) => n.note_type !== "paper" && n.note_type !== "ai");
    if (thoughts.length) {
      lines.push("## Thoughts", "");
      for (const n of thoughts) lines.push(`- ${n.content_text.replace(/\n+/g, " ")}${n.page_number ? ` (p. ${n.page_number})` : ""}`);
      lines.push("");
    }
    const hls = (hlBy.get(p.id) ?? []).sort((a, b) => a.page_number - b.page_number);
    if (hls.length) {
      lines.push("## Highlights", "");
      for (const h of hls) {
        lines.push(`> ${h.selected_text.replace(/\s+/g, " ")}`, `> — p. ${h.page_number}`, "");
        if (h.annotation?.trim()) lines.push(h.annotation.trim(), "");
      }
    }
    const ai = ns.filter((n) => n.note_type === "ai");
    if (ai.length) {
      lines.push("## AI answers", "", "*Generated by an AI assistant, not my own notes. Check against the paper.*", "");
      for (const n of ai) {
        lines.push(`> [!quote] ${n.source ?? "AI"}${n.page_number ? ` · about p. ${n.page_number}` : ""}`);
        if (n.selected_text) lines.push(`> *“${n.selected_text.replace(/\s+/g, " ")}”*`, ">");
        for (const l of n.content_text.split("\n")) lines.push(`> ${l}`);
        lines.push("");
      }
    }
    files[`${ROOT}/Papers/${name}.md`] = lines.join("\n");
  }

  if (!vault.length && !papers.length) files[`${ROOT}/Welcome.md`] = "# PaperPocket\n\nNothing here yet.\n";
  return { files, pdfPaths };
}
