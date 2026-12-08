/**
 * Obsidian-style links and tags in Markdown (pure functions, unit-tested).
 *
 *   [[Title]]            link to a note or a paper by its title
 *   [[Title|shown text]] link with an alias
 *   [[Title#Heading]]    link to a heading (we open the note)
 *   ![[Title]]           embed (rendered as a link card)
 *   #tag  #nested/tag    tags
 */

export interface WikiLink {
  /** The target title, without alias or heading. */
  target: string;
  alias: string | null;
  heading: string | null;
  embed: boolean;
  /** Offset of the opening "[[" (or "!") in the source. */
  index: number;
  raw: string;
}

const LINK_RE = /(!?)\[\[([^\[\]\n]+?)\]\]/g;

/** Blank out fenced code, inline code and HTML comments so links/tags inside them are ignored. */
export function maskCode(md: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, " ");
  return md
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?(^\1[^\n]*$|(?![\s\S]))/gm, blank)
    .replace(/`[^`\n]+`/g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank);
}

export function splitLinkInner(inner: string): { target: string; alias: string | null; heading: string | null } {
  let rest = inner;
  let alias: string | null = null;
  const bar = rest.indexOf("|");
  if (bar >= 0) {
    alias = rest.slice(bar + 1).trim() || null;
    rest = rest.slice(0, bar);
  }
  let heading: string | null = null;
  const hash = rest.indexOf("#");
  if (hash >= 0) {
    heading = rest.slice(hash + 1).trim() || null;
    rest = rest.slice(0, hash);
  }
  return { target: rest.trim(), alias, heading };
}

export function parseLinks(md: string): WikiLink[] {
  const src = maskCode(md);
  const out: WikiLink[] = [];
  for (const m of src.matchAll(LINK_RE)) {
    const { target, alias, heading } = splitLinkInner(m[2]);
    if (!target) continue;
    out.push({ target, alias, heading, embed: m[1] === "!", index: m.index!, raw: md.slice(m.index!, m.index! + m[0].length) });
  }
  return out;
}

/** Obsidian tag rules: letters/digits/_/-// and at least one non-digit; must follow start or whitespace. */
const TAG_RE = /(^|[\s(])#([\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*)/gu;

export function parseTags(md: string): string[] {
  const src = maskCode(md).replace(LINK_RE, (m) => " ".repeat(m.length));
  const seen = new Set<string>();
  for (const m of src.matchAll(TAG_RE)) {
    const tag = m[2].replace(/\/+$/, "");
    if (tag) seen.add(tag.toLowerCase());
  }
  return [...seen];
}

/** Comparison key for titles: case-insensitive, whitespace-collapsed. */
export function titleKey(t: string): string {
  return t.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Point every link to `from` at `to` instead, keeping aliases and headings. */
export function renameLinks(md: string, from: string, to: string): string {
  const key = titleKey(from);
  return md.replace(LINK_RE, (whole, bang: string, inner: string) => {
    const { target } = splitLinkInner(inner);
    if (titleKey(target) !== key) return whole;
    const bar = inner.indexOf("|");
    const hash = inner.indexOf("#");
    const cut = [bar, hash].filter((i) => i >= 0).sort((a, b) => a - b)[0];
    const suffix = cut === undefined ? "" : inner.slice(cut);
    return `${bang}[[${to}${suffix}]]`;
  });
}

/** Does `md` mention `title` as plain text (whole words, outside links and code)? */
export function hasUnlinkedMention(md: string, title: string): boolean {
  return unlinkedMentionIndex(md, title) >= 0;
}

function unlinkedMentionIndex(md: string, title: string): number {
  const t = title.trim();
  if (t.length < 3) return -1;
  const src = maskCode(md).replace(LINK_RE, (m) => " ".repeat(m.length));
  const re = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escapeRe(t)})(?![\\p{L}\\p{N}_])`, "iu");
  const m = re.exec(src);
  return m ? m.index + m[1].length : -1;
}

/** Turn the first plain mention of `title` into a [[link]] (keeping the original wording as alias if it differs). */
export function linkFirstMention(md: string, title: string): string {
  const i = unlinkedMentionIndex(md, title);
  if (i < 0) return md;
  const found = md.slice(i, i + title.trim().length);
  const link = found === title.trim() ? `[[${title.trim()}]]` : `[[${title.trim()}|${found}]]`;
  return md.slice(0, i) + link + md.slice(i + found.length);
}

/** A line of context around position `index`, for backlink previews. */
export function contextAround(md: string, index: number, max = 160): string {
  const start = md.lastIndexOf("\n", index - 1) + 1;
  let end = md.indexOf("\n", index);
  if (end < 0) end = md.length;
  let line = md.slice(start, end).trim();
  if (line.length > max) {
    const rel = index - start;
    const from = Math.max(0, rel - max / 2);
    line = (from > 0 ? "…" : "") + line.slice(from, from + max).trim() + "…";
  }
  return line.replace(/^[#>*\-+\s]+/, "");
}

/** A title that is safe as a file name on every OS (and still readable). */
export function safeFileName(title: string): string {
  const s = title
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
    .replace(/[. ]+$/, "");
  return s || "Untitled";
}

/** Title for a new note that doesn't clash with existing ones: "Untitled", "Untitled 1", … */
export function uniqueTitle(wanted: string, taken: Iterable<string>): string {
  const keys = new Set([...taken].map(titleKey));
  const base = wanted.trim() || "Untitled";
  if (!keys.has(titleKey(base))) return base;
  for (let i = 1; ; i++) if (!keys.has(titleKey(`${base} ${i}`))) return `${base} ${i}`;
}

/** The text before the cursor ends in an open "[[query" → return the query (for autocomplete). */
export function openLinkQuery(before: string): string | null {
  const i = before.lastIndexOf("[[");
  if (i < 0) return null;
  const q = before.slice(i + 2);
  if (q.includes("]]") || q.includes("\n") || q.length > 80) return null;
  return q;
}
