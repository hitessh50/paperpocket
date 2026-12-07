/**
 * Pure parsers for metadata sources (unit tested in tests/metadata.test.ts).
 */
import { cleanText, extractArxivId, extractDoi, normalizeDate } from "./normalize";
import { emptyMetadata, type PaperMetadata } from "./types";

/* ---------- CSL-JSON (doi.org content negotiation: Crossref, DataCite, mEDRA…) ---------- */

interface CslName {
  given?: string;
  family?: string;
  literal?: string;
  name?: string;
}
interface CslDate {
  "date-parts"?: (number | string)[][];
  raw?: string;
}

function cslDate(d?: CslDate): string | null {
  const parts = d?.["date-parts"]?.[0];
  if (parts?.length && parts[0]) return parts.map((p, i) => (i ? String(p).padStart(2, "0") : String(p))).join("-");
  return normalizeDate(d?.raw);
}

export function parseCsl(csl: Record<string, unknown>): PaperMetadata {
  const m = emptyMetadata();
  const title = Array.isArray(csl.title) ? csl.title[0] : csl.title;
  m.title = cleanText(title as string);
  const subtitle = Array.isArray(csl.subtitle) ? csl.subtitle[0] : csl.subtitle;
  if (m.title && subtitle && typeof subtitle === "string") m.title = `${m.title}: ${cleanText(subtitle)}`;
  m.authors = ((csl.author as CslName[]) ?? [])
    .map((a) => a.literal ?? a.name ?? [a.given, a.family].filter(Boolean).join(" "))
    .map((s) => s.trim())
    .filter(Boolean);
  m.abstract = cleanText(csl.abstract as string);
  const container = Array.isArray(csl["container-title"]) ? csl["container-title"][0] : csl["container-title"];
  m.publication = cleanText((container as string) || (csl.publisher as string));
  m.publication_date =
    cslDate(csl.issued as CslDate) ??
    cslDate(csl["published-print"] as CslDate) ??
    cslDate(csl["published-online"] as CslDate) ??
    cslDate(csl.created as CslDate);
  m.doi = extractDoi(csl.DOI as string);
  const subj = (csl.subject as string[]) ?? [];
  const kw = typeof csl.keyword === "string" ? csl.keyword.split(/[,;]\s*/) : [];
  m.keywords = [...new Set([...kw, ...subj].map((s) => s.trim()).filter(Boolean))].slice(0, 20);
  m.source_url = (csl.URL as string) ?? (m.doi ? `https://doi.org/${m.doi}` : null);
  return m;
}

/* ---------- arXiv Atom API ---------- */

const tag = (xml: string, name: string) => xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1];

export function parseArxivAtom(xml: string): PaperMetadata | null {
  const entry = tag(xml, "entry");
  if (!entry) return null;
  const title = cleanText(tag(entry, "title"));
  if (!title || /^error$/i.test(title)) return null;
  const m = emptyMetadata();
  m.title = title;
  m.authors = [...entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map((x) => cleanText(x[1])!).filter(Boolean);
  m.abstract = cleanText(tag(entry, "summary"));
  m.publication_date = normalizeDate(tag(entry, "published"));
  m.doi = extractDoi(tag(entry, "arxiv:doi"));
  m.publication = cleanText(tag(entry, "arxiv:journal_ref")) ?? "arXiv";
  const id = tag(entry, "id") ?? "";
  m.arxiv_id = extractArxivId(id);
  m.keywords = [...entry.matchAll(/<category[^>]*term="([^"]+)"/g)].map((x) => x[1]).slice(0, 10);
  if (m.arxiv_id) {
    m.source_url = `https://arxiv.org/abs/${m.arxiv_id}`;
    m.pdf_url = `https://arxiv.org/pdf/${m.arxiv_id}`;
  }
  return m;
}

/* ---------- HTML <meta> tags (Highwire/Google Scholar, Dublin Core, PRISM, OpenGraph) ---------- */

function decodeEntities(s: string) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

export function parseMetaTags(html: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const head = html.slice(0, 600_000);
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const t = m[0];
    const key = t.match(/\b(?:name|property|itemprop)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const content = t.match(/\bcontent\s*=\s*("([^"]*)"|'([^']*)')/i);
    const val = content ? decodeEntities(content[2] ?? content[3] ?? "").trim() : "";
    if (!key || !val) continue;
    out.set(key, [...(out.get(key) ?? []), val]);
  }
  return out;
}

export function parseHtmlMetadata(html: string, pageUrl: string): PaperMetadata {
  const tags = parseMetaTags(html);
  const first = (...keys: string[]) => {
    for (const k of keys) {
      const v = tags.get(k)?.[0];
      if (v) return v;
    }
    return null;
  };
  const all = (...keys: string[]) => {
    for (const k of keys) {
      const v = tags.get(k);
      if (v?.length) return v;
    }
    return [] as string[];
  };
  const m = emptyMetadata();
  m.title = cleanText(first("citation_title", "dc.title", "prism.title", "og:title", "twitter:title"));
  if (!m.title) m.title = cleanText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  const authors = all("citation_author", "dc.creator", "author");
  m.authors = authors.flatMap((a) => (authors.length === 1 && a.includes(";") ? a.split(";") : [a])).map((a) => {
    const s = a.trim();
    // "Last, First" → "First Last"
    const parts = s.split(/,\s*/);
    return parts.length === 2 && !/\d/.test(s) ? `${parts[1]} ${parts[0]}` : s;
  }).filter(Boolean);
  m.abstract = cleanText(first("citation_abstract", "dc.description", "description", "og:description"));
  m.publication = cleanText(
    first("citation_journal_title", "citation_conference_title", "prism.publicationname", "citation_publisher", "dc.publisher"),
  );
  m.publication_date = normalizeDate(
    first("citation_publication_date", "citation_date", "citation_online_date", "dc.date", "prism.publicationdate", "article:published_time"),
  );
  m.doi = extractDoi(first("citation_doi", "dc.identifier", "prism.doi", "bepress_citation_doi"));
  const kw = all("citation_keywords", "keywords", "dc.subject");
  m.keywords = [...new Set(kw.flatMap((k) => k.split(/[;,]\s*/)).map((k) => k.trim()).filter(Boolean))].slice(0, 20);
  const pdf = first("citation_pdf_url", "eprints.document_url");
  if (pdf) {
    try {
      m.pdf_url = new URL(pdf, pageUrl).toString();
    } catch {
      /* ignore */
    }
  }
  m.arxiv_id = extractArxivId(first("citation_arxiv_id") ?? (pageUrl.includes("arxiv.org") ? pageUrl : null));
  m.source_url = pageUrl;
  return m;
}

/** A page with only a generic <title> isn't real paper metadata. */
export function looksLikePaperMetadata(m: PaperMetadata) {
  return Boolean(m.doi || m.authors.length || m.pdf_url || m.publication || m.arxiv_id);
}
