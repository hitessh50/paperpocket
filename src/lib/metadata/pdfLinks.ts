/**
 * Pure helpers that find likely PDF links for a paper. No network here, so they
 * can be unit-tested; the server-side finder (server/findPdf.ts) feeds them pages
 * and API answers.
 */

export interface PdfCandidate {
  url: string;
  /** Human-readable origin, e.g. "arXiv", "open-access copy (OpenAlex)". */
  via: string;
}

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/").replace(/&#47;/g, "/").replace(/&quot;/g, '"');

function abs(href: string, base: string): string | null {
  try {
    const u = new URL(decode(href.trim()), base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Rewrites well-known landing-page URLs to their PDF URL. Each rule is a stable,
 * documented URL pattern on that site; anything else returns null.
 */
export function knownPdfUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "");
  const path = u.pathname;
  // OpenReview: /forum?id=X → /pdf?id=X
  if (host === "openreview.net" && (path === "/forum" || path === "/pdf") && u.searchParams.get("id"))
    return `https://openreview.net/pdf?id=${encodeURIComponent(u.searchParams.get("id")!)}`;
  // ACL Anthology: /2023.acl-long.1/ → /2023.acl-long.1.pdf
  if (host === "aclanthology.org") {
    const id = path.replace(/^\/|\/$/g, "");
    if (/^[\w.-]+$/.test(id) && !id.endsWith(".pdf")) return `https://aclanthology.org/${id}.pdf`;
  }
  // NeurIPS proceedings: …-Abstract.html → …-Paper.pdf (and -Abstract-Conference → -Paper-Conference)
  if (host === "proceedings.neurips.cc" || host === "papers.nips.cc") {
    const m = path.match(/^(.*)\/hash\/([0-9a-f]+)-Abstract(-[\w]+)?\.html$/);
    if (m) return `https://${host}${m[1].replace("/hash", "")}/file/${m[2]}-Paper${m[3] ?? ""}.pdf`;
  }
  // PMLR: /v202/x23a.html → /v202/x23a/x23a.pdf
  if (host === "proceedings.mlr.press") {
    const m = path.match(/^\/(v\d+)\/([\w-]+)\.html$/);
    if (m) return `https://proceedings.mlr.press/${m[1]}/${m[2]}/${m[2]}.pdf`;
  }
  // CVF open access: /content/…/html/X_paper.html → /content/…/papers/X_paper.pdf
  if (host === "openaccess.thecvf.com" && /\/html\/.+\.html$/.test(path))
    return `https://openaccess.thecvf.com${path.replace("/html/", "/papers/").replace(/\.html$/, ".pdf")}`;
  // bioRxiv / medRxiv: /content/10.1101/xxx(v2) → …(v2).full.pdf
  if ((host === "biorxiv.org" || host === "medrxiv.org") && /^\/content\/10\.1101\/[^/]+$/.test(path))
    return `https://www.${host}${path.replace(/\.full$/, "")}.full.pdf`;
  // Springer: /article/10.x/y → /content/pdf/10.x/y.pdf
  if (host === "link.springer.com") {
    const m = path.match(/^\/(article|chapter)\/(10\..+)$/);
    if (m) return `https://link.springer.com/content/pdf/${m[2]}.pdf`;
  }
  // Nature: /articles/s41586-… → /articles/s41586-….pdf
  if (host === "nature.com" && /^\/articles\/[\w.-]+$/.test(path) && !path.endsWith(".pdf"))
    return `https://www.nature.com${path}.pdf`;
  // MDPI: /2073-4441/15/3/123 (or …/htm) → …/pdf
  if (host === "mdpi.com" && /^\/[\d-]+x?\/\d+\/\d+\/\d+(\/htm)?$/.test(path))
    return `https://www.mdpi.com${path.replace(/\/htm$/, "")}/pdf`;
  // PubMed Central: /pmc/articles/PMC123/ or pmc.ncbi.nlm.nih.gov/articles/PMC123/ → …/pdf/
  const pmc = path.match(/\/articles\/(PMC\d+)\/?$/);
  if (pmc && (host === "ncbi.nlm.nih.gov" || host === "pmc.ncbi.nlm.nih.gov"))
    return `https://pmc.ncbi.nlm.nih.gov/articles/${pmc[1]}/pdf/`;
  // Semantic Scholar reader / SSRN have no stable rule → null.
  return null;
}

/**
 * PDF links advertised in a page: citation meta tags, <link rel=alternate type=pdf>,
 * and anchors whose href ends in .pdf or whose text says "PDF".
 */
export function pdfLinksFromHtml(html: string, pageUrl: string): string[] {
  const out: string[] = [];
  const add = (href: string | undefined) => {
    const u = href ? abs(href, pageUrl) : null;
    if (u && !out.includes(u)) out.push(u);
  };
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const name = tag.match(/\b(?:name|property)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    if (name === "citation_pdf_url" || name === "eprints.document_url" || name === "bepress_citation_pdf_url")
      add(tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1]);
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (/type\s*=\s*["']application\/pdf["']/i.test(tag)) add(tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1]);
  }
  if (out.length) return out; // the page names its PDF; don't guess from links
  const site = (h: string) => h.replace(/^www\./, "").split(".").slice(-2).join(".");
  const pageSite = (() => {
    try {
      return site(new URL(pageUrl).hostname);
    } catch {
      return "";
    }
  })();
  const anchors: { href: string; score: number }[] = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]{0,300}?)<\/a>/gi)) {
    const href = m[1].match(/\bhref\s*=\s*["']([^"'#]+)["']/i)?.[1];
    if (!href || /^(javascript|mailto):/i.test(href)) continue;
    const text = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const attrs = m[1];
    let score = 0;
    if (/\.pdf($|[?#])/i.test(href)) score += 2;
    if (/\/pdf(\/|$|\?)/i.test(href)) score += 1;
    if (/\b(download|view|full[- ]?text)?\s*pdf\b/i.test(text) || /\bpdf\b/i.test(attrs.replace(/href=["'][^"']*["']/i, "")))
      score += 2;
    if (/supplement|appendix|poster|slides|errat|\/esm\/|mediaobjects|moesm|abstracts/i.test(href + " " + text)) score -= 3;
    const target = abs(href, pageUrl);
    if (!target) continue;
    const host = new URL(target).hostname;
    // Only this site's own files (or arXiv): a page can link to many unrelated PDFs.
    if (site(host) !== pageSite && !host.endsWith("arxiv.org")) continue;
    if (score >= 2) anchors.push({ href, score });
  }
  anchors.sort((a, b) => b.score - a.score);
  for (const a of anchors.slice(0, 4)) add(a.href);
  return out;
}

/** OpenAlex work JSON → open-access PDF links, best first. */
export function pdfLinksFromOpenAlex(work: unknown): string[] {
  const w = work as {
    best_oa_location?: { pdf_url?: string | null } | null;
    locations?: { pdf_url?: string | null; landing_page_url?: string | null }[];
    open_access?: { oa_url?: string | null };
    ids?: Record<string, string>;
  } | null;
  if (!w) return [];
  const out: string[] = [];
  const add = (u?: string | null) => {
    if (u && /^https?:\/\//.test(u) && !out.includes(u)) out.push(u);
  };
  add(w.best_oa_location?.pdf_url);
  for (const l of w.locations ?? []) add(l.pdf_url);
  for (const l of w.locations ?? []) {
    const arx = l.landing_page_url?.match(/arxiv\.org\/abs\/([^?#\s]+)/i)?.[1];
    if (arx) add(`https://arxiv.org/pdf/${arx}`);
  }
  const oa = w.open_access?.oa_url;
  if (oa && /\.pdf($|\?)/i.test(oa)) add(oa);
  return out;
}

/** Semantic Scholar paper JSON → PDF links. */
export function pdfLinksFromSemanticScholar(paper: unknown): string[] {
  const p = paper as { openAccessPdf?: { url?: string | null } | null; externalIds?: Record<string, string> } | null;
  if (!p) return [];
  const out: string[] = [];
  if (p.openAccessPdf?.url) out.push(p.openAccessPdf.url);
  const arx = p.externalIds?.ArXiv;
  if (arx) out.push(`https://arxiv.org/pdf/${arx}`);
  return out;
}

/** Links inside a post's embed HTML (X/Twitter oEmbed), in order, skipping the post's own links. */
export function linksFromPostHtml(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const u = decode(m[1]);
    if (!/^https?:\/\//.test(u)) continue;
    if (/^https?:\/\/(www\.)?(twitter|x)\.com\//i.test(u)) continue; // profile, hashtags, the post itself
    if (!out.includes(u)) out.push(u);
  }
  return out;
}

/** Bot-check / interstitial pages that carry no paper information. */
export const isChallengePage = (html: string) =>
  /<title[^>]*>[^<]*(just a moment|verifying your browser|checking your browser|attention required|access denied|are you a robot|captcha|security check)/i.test(
    html,
  );

/** ScienceDirect "pii" identifier from a link, which Crossref can map to a DOI. */
export const extractPii = (raw: string) => raw.match(/sciencedirect\.com\/science\/article\/(?:abs\/)?pii\/(S?[0-9X]{10,})/i)?.[1] ?? null;

export const isPostUrl = (raw: string) =>
  /^https?:\/\/(www\.|mobile\.)?(twitter|x)\.com\/[^/]+\/status\/\d+/i.test(raw.trim());

/** Normalises a title for comparing two records of the same paper. */
export const titleKey = (t: string) =>
  t.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();

export function dedupeCandidates(list: PdfCandidate[], max = 6): PdfCandidate[] {
  const seen = new Set<string>();
  const out: PdfCandidate[] = [];
  for (const c of list) {
    const key = c.url.replace(/^http:/, "https:").replace(/\/$/, "").replace(/(arxiv\.org\/pdf\/[^v?]+)v\d+$/, "$1");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length >= max) break;
  }
  return out;
}
