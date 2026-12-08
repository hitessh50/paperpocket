"use client";
/**
 * Markdown → safe HTML for the vault's reading view, with Obsidian extras:
 * [[wiki links]] (resolved to notes/papers), ![[embeds]], #tags and task checkboxes.
 */
import { Marked, type Tokens } from "marked";
import DOMPurify from "dompurify";
import { splitLinkInner } from "./links";
import type { Target } from "./index";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function renderMarkdown(md: string, resolve: (title: string) => Target | null): string {
  const marked = new Marked({ gfm: true, breaks: true });
  marked.use({
    extensions: [
      {
        name: "wikilink",
        level: "inline",
        start: (src: string) => {
          const i = src.indexOf("[[");
          if (i < 0) return undefined;
          return i > 0 && src[i - 1] === "!" ? i - 1 : i;
        },
        tokenizer(src: string) {
          const m = /^(!?)\[\[([^\[\]\n]+?)\]\]/.exec(src);
          if (!m) return undefined;
          const { target, alias, heading } = splitLinkInner(m[2]);
          if (!target) return undefined;
          return { type: "wikilink", raw: m[0], target, alias, heading, embed: m[1] === "!" };
        },
        renderer(token: Tokens.Generic) {
          const t = resolve(token.target as string);
          const label = (token.alias as string | null) ?? (token.target as string);
          const attrs = [
            `data-link="${esc(token.target as string)}"`,
            `data-kind="${t ? t.kind : "missing"}"`,
            t ? `data-id="${esc(t.id)}"` : "",
            token.heading ? `data-heading="${esc(token.heading as string)}"` : "",
          ].join(" ");
          if (token.embed)
            return `<a href="#" class="wikilink wikilink-embed" ${attrs}><span class="wl-kind">${t?.kind === "paper" ? "Paper" : t ? "Note" : "Not created yet"}</span><span class="wl-title">${esc(t?.title ?? label)}</span></a>`;
          return `<a href="#" class="wikilink${t ? "" : " is-missing"}" ${attrs}>${esc(label)}</a>`;
        },
      },
      {
        name: "hashtag",
        level: "inline",
        start: (src: string) => {
          const m = /(^|[\s(])#[\p{L}\p{N}_\-/]/u.exec(src);
          return m ? m.index + m[1].length : undefined;
        },
        tokenizer(src: string) {
          const m = /^#([\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*)/u.exec(src);
          if (!m) return undefined;
          return { type: "hashtag", raw: m[0], tag: m[1].replace(/\/+$/, "") };
        },
        renderer(token: Tokens.Generic) {
          return `<a href="#" class="vault-tag" data-tag="${esc((token.tag as string).toLowerCase())}">#${esc(token.tag as string)}</a>`;
        },
      },
    ],
  });
  const html = marked.parse(md, { async: false }) as string;
  return DOMPurify.sanitize(html, { ADD_ATTR: ["target"], FORBID_TAGS: ["style", "form"] });
}

/** Offsets of task markers ("[ ]"/"[x]") in source order, outside code. */
export function taskMarkers(md: string, masked: string): number[] {
  const out: number[] = [];
  const re = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[( |x|X)\]/gm;
  for (const m of masked.matchAll(re)) out.push(m.index! + m[0].length - 2);
  void md;
  return out;
}

/** Toggle the n-th task checkbox in the source. */
export function toggleTask(md: string, masked: string, n: number): string {
  const at = taskMarkers(md, masked)[n];
  if (at === undefined) return md;
  const next = md[at] === " " ? "x" : " ";
  return md.slice(0, at) + next + md.slice(at + 1);
}
