/** Pure helpers shared by client and server. */

const DOI_RE = /\b(10\.\d{4,9}\/[^\s"'<>]+)/i;

/** Extract and normalise a DOI from free text or a doi.org URL. */
export function extractDoi(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.trim();
  try {
    s = decodeURIComponent(s);
  } catch {
    /* keep raw */
  }
  const m = s.match(DOI_RE);
  if (!m) return null;
  // Trim trailing punctuation that often follows DOIs in prose / PDFs.
  return m[1].replace(/[.,;:)\]}>]+$/, "").replace(/\.pdf$/i, "").toLowerCase();
}

const ARXIV_NEW = /(?:arxiv\.org\/(?:abs|pdf|html)\/|arxiv:\s*)?(\d{4}\.\d{4,5})(v\d+)?/i;
const ARXIV_OLD = /(?:arxiv\.org\/(?:abs|pdf)\/|arxiv:\s*)([a-z-]+(?:\.[A-Z]{2})?\/\d{7})(v\d+)?/i;

/** Extract an arXiv identifier (without version) from a URL, "arXiv:..." or bare id. */
export function extractArxivId(input: string | null | undefined): string | null {
  if (!input) return null;
  const s = input.trim();
  const isArxivContext = /arxiv/i.test(s) || /^\d{4}\.\d{4,5}(v\d+)?$/.test(s);
  if (!isArxivContext) return null;
  const m = s.match(ARXIV_NEW) ?? s.match(ARXIV_OLD);
  return m ? m[1] : null;
}

export function normalizeTitle(t: string | null | undefined) {
  return (t ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function isHttpUrl(s: string) {
  try {
    const u = new URL(s.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** Collapse whitespace and strip JATS/HTML tags (Crossref abstracts are JATS XML). */
export function cleanText(s: string | null | undefined): string | null {
  if (!s) return null;
  const out = s
    .replace(/<jats:title>[^<]*<\/jats:title>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return out || null;
}

/** "2023-05-14T..." | "2023/5/14" | "May 2023" → "2023-05-14" | "2023-05" | "2023". */
export function normalizeDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.trim();
  const iso = t.match(/^(\d{4})(?:[-/](\d{1,2}))?(?:[-/](\d{1,2}))?/);
  if (iso) {
    const [, y, m, d] = iso;
    return [y, m?.padStart(2, "0"), d?.padStart(2, "0")].filter(Boolean).join("-");
  }
  const year = t.match(/\b(19|20)\d{2}\b/);
  return year ? year[0] : null;
}

export function yearOf(date: string | null | undefined) {
  return date?.slice(0, 4) ?? null;
}
