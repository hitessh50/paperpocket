"use client";
import { APP_NAME } from "../config";
import { db } from "../db/local";
import { formatAuthors } from "../format";
import { alive } from "./write";

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const stamp = () => new Date().toISOString().slice(0, 10);

/** Full JSON backup of library metadata, notes, highlights, tags, collections (PDFs excluded). */
export async function exportJson() {
  const d = db();
  const data: Record<string, unknown[]> = {};
  for (const t of ["papers", "notes", "highlights", "bookmarks", "tags", "paper_tags", "collections", "collection_papers"] as const) {
    data[t] = (await d.table(t).toArray()).filter(alive);
  }
  download(
    `${APP_NAME.toLowerCase()}-backup-${stamp()}.json`,
    JSON.stringify({ app: APP_NAME, exported_at: new Date().toISOString(), version: 1, data }, null, 2),
    "application/json",
  );
}

/** Every paper's notes and highlights as one Markdown file. */
export async function exportMarkdown() {
  const d = db();
  const papers = (await d.papers.toArray()).filter(alive).sort((a, b) => a.title.localeCompare(b.title));
  const notes = (await d.notes.toArray()).filter(alive);
  const hls = (await d.highlights.toArray()).filter(alive);
  const htmlToMd = (html: string) => {
    const el = document.createElement("div");
    el.innerHTML = html;
    const lines: string[] = [];
    el.childNodes.forEach((n) => {
      const e = n as HTMLElement;
      const text = e.textContent?.trim() ?? "";
      if (!text) return;
      if (/^H[1-3]$/.test(e.tagName)) lines.push(`${"#".repeat(Number(e.tagName[1]) + 2)} ${text}`);
      else if (e.tagName === "UL") e.querySelectorAll("li").forEach((li) => lines.push(`- ${li.textContent?.trim()}`));
      else if (e.tagName === "OL") e.querySelectorAll("li").forEach((li, i) => lines.push(`${i + 1}. ${li.textContent?.trim()}`));
      else if (e.tagName === "BLOCKQUOTE") lines.push(`> ${text}`);
      else lines.push(text);
    });
    return lines.join("\n\n");
  };
  let md = `# ${APP_NAME} notes\n\nExported ${new Date().toLocaleString()}\n`;
  for (const p of papers) {
    const pn = notes.filter((n) => n.paper_id === p.id && n.content_text.trim());
    const ph = hls.filter((h) => h.paper_id === p.id).sort((a, b) => a.page_number - b.page_number);
    if (!pn.length && !ph.length) continue;
    md += `\n---\n\n## ${p.title}\n\n_${formatAuthors(p.authors, 4)}${p.publication_date ? ` · ${p.publication_date.slice(0, 4)}` : ""}${p.doi ? ` · doi:${p.doi}` : ""}_\n`;
    const book = pn.find((n) => n.note_type === "paper");
    if (book) md += `\n### Notebook\n\n${htmlToMd(book.content)}\n`;
    const others = pn.filter((n) => n.note_type !== "paper" && n.note_type !== "ai");
    const aiAnswers = pn.filter((n) => n.note_type === "ai");
    if (others.length) {
      md += `\n### Thoughts\n\n`;
      for (const n of others) md += `- ${n.content_text.replace(/\n+/g, " ")}${n.page_number ? ` (p. ${n.page_number})` : ""}\n`;
    }
    if (aiAnswers.length) {
      md += `\n### AI answers (generated, not my notes)\n\n`;
      for (const n of aiAnswers)
        md += `> _${n.source ?? "AI"}${n.page_number ? `, about p. ${n.page_number}` : ""}_\n\n${n.content_text}\n\n`;
    }
    if (ph.length) {
      md += `\n### Highlights\n\n`;
      for (const h of ph) md += `> ${h.selected_text} (p. ${h.page_number})\n${h.annotation ? `\n${h.annotation}\n` : ""}\n`;
    }
  }
  const loose = notes.filter((n) => !n.paper_id && n.content_text.trim());
  if (loose.length) {
    md += `\n---\n\n## Other thoughts\n\n`;
    for (const n of loose) md += `- ${n.content_text.replace(/\n+/g, " ")}\n`;
  }
  download(`${APP_NAME.toLowerCase()}-notes-${stamp()}.md`, md, "text/markdown");
}
