"use client";
import { zipSync, strToU8 } from "fflate";
import { db } from "../db/local";
import { buildVaultFiles } from "../vault/obsidian";
import { alive } from "./write";

/** Rich-text notebook HTML → Markdown (headings, lists, tasks, quotes, bold/italic, links, code). */
export function htmlToMarkdown(html: string): string {
  const root = document.createElement("div");
  root.innerHTML = html;
  const inline = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? "";
    if (!(n instanceof HTMLElement)) return "";
    const inner = [...n.childNodes].map(inline).join("");
    switch (n.tagName) {
      case "STRONG":
      case "B":
        return inner.trim() ? `**${inner}**` : inner;
      case "EM":
      case "I":
        return inner.trim() ? `*${inner}*` : inner;
      case "S":
        return `~~${inner}~~`;
      case "CODE":
        return `\`${inner}\``;
      case "A":
        return n.getAttribute("href") ? `[${inner}](${n.getAttribute("href")})` : inner;
      case "BR":
        return "\n";
      default:
        return inner;
    }
  };
  const block = (n: Node, depth = 0): string[] => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent?.trim() ? [n.textContent.trim()] : [];
    if (!(n instanceof HTMLElement)) return [];
    const kids = [...n.childNodes];
    switch (n.tagName) {
      case "H1":
      case "H2":
      case "H3":
      case "H4":
        return [`${"#".repeat(Number(n.tagName[1]))} ${inline(n).trim()}`, ""];
      case "P":
        return [inline(n).trim(), ""];
      case "BLOCKQUOTE":
        return [...kids.flatMap((k) => block(k)).filter((l) => l !== "").map((l) => `> ${l}`), ""];
      case "PRE":
        return ["```", n.textContent?.replace(/\n$/, "") ?? "", "```", ""];
      case "HR":
        return ["---", ""];
      case "UL":
      case "OL": {
        const out: string[] = [];
        let i = 1;
        for (const li of kids) {
          if (!(li instanceof HTMLElement) || li.tagName !== "LI") continue;
          const task = li.getAttribute("data-type") === "taskItem" || n.getAttribute("data-type") === "taskList";
          const checked = li.getAttribute("data-checked") === "true";
          const marker = n.tagName === "OL" ? `${i++}.` : "-";
          const text = [...li.childNodes]
            .filter((c) => !(c instanceof HTMLElement && (c.tagName === "UL" || c.tagName === "OL")) && !(c instanceof HTMLElement && c.tagName === "LABEL"))
            .map(inline)
            .join(" ")
            .trim();
          out.push(`${"  ".repeat(depth)}${marker} ${task ? `[${checked ? "x" : " "}] ` : ""}${text}`);
          for (const c of li.children) if (c.tagName === "UL" || c.tagName === "OL") out.push(...block(c, depth + 1).filter(Boolean));
        }
        return depth ? out : [...out, ""];
      }
      default:
        return kids.flatMap((k) => block(k, depth));
    }
  };
  return [...root.childNodes]
    .flatMap((n) => block(n))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Download the library as an Obsidian vault (.zip). */
export async function exportObsidianVault(includePdfs: boolean): Promise<{ notes: number; papers: number; pdfs: number }> {
  const d = db();
  const [papers, notes, highlights, vault, tags, ptags] = await Promise.all([
    d.papers.toArray(),
    d.notes.toArray(),
    d.highlights.toArray(),
    d.vault_notes.toArray(),
    d.tags.toArray(),
    d.paper_tags.toArray(),
  ]);
  const tagName = new Map(tags.filter(alive).map((t) => [t.id, t.name]));
  const tagsByPaper = new Map<string, string[]>();
  for (const pt of ptags.filter(alive)) {
    const n = tagName.get(pt.tag_id);
    if (n) tagsByPaper.set(pt.paper_id, [...(tagsByPaper.get(pt.paper_id) ?? []), n]);
  }
  const files = includePdfs ? await d.files.toArray() : [];
  const pdfIds = new Set(files.map((f) => f.paper_id));
  const built = buildVaultFiles({ papers, notes, highlights, vault, tagsByPaper, pdfs: pdfIds }, htmlToMarkdown);

  const zip: Record<string, Uint8Array> = {};
  for (const [path, text] of Object.entries(built.files)) zip[path] = strToU8(text);
  for (const f of files) {
    const path = built.pdfPaths.get(f.paper_id);
    if (path) zip[path] = new Uint8Array(await f.blob.arrayBuffer());
  }
  // PDFs are already compressed: store them as-is to keep exporting fast.
  const data = zipSync(
    Object.fromEntries(Object.entries(zip).map(([p, u]) => [p, [u, { level: p.endsWith(".pdf") ? 0 : 6 }]])),
  );
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `PaperPocket-vault-${new Date().toISOString().slice(0, 10)}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return {
    notes: vault.filter(alive).length,
    papers: papers.filter(alive).length,
    pdfs: built.pdfPaths.size,
  };
}
