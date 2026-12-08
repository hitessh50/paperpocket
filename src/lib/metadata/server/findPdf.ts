import "server-only";
import type { PaperMetadata } from "../types";
import {
  dedupeCandidates,
  knownPdfUrl,
  pdfLinksFromHtml,
  pdfLinksFromOpenAlex,
  pdfLinksFromSemanticScholar,
  titleKey,
  type PdfCandidate,
} from "../pdfLinks";

const UA = "PaperPocket/1.0 (personal research reader)";

async function getJson(url: string, ms = 9000): Promise<unknown | null> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(ms) }).catch(
    () => null,
  );
  if (!res?.ok) return null;
  return res.json().catch(() => null);
}

const openAlexByDoi = (doi: string) => getJson(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}`);
const s2ByDoi = (doi: string) =>
  getJson(`https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}?fields=openAccessPdf,externalIds`);

/** Finds a work on OpenAlex by exact (normalised) title. Returns it only on an exact title match. */
async function openAlexByTitle(title: string): Promise<{ work: unknown; doi: string | null } | null> {
  const q = title.replace(/[,:|]/g, " ").slice(0, 250);
  const data = (await getJson(`https://api.openalex.org/works?filter=title.search:${encodeURIComponent(q)}&per_page=5`)) as {
    results?: { title?: string; doi?: string | null }[];
  } | null;
  const want = titleKey(title);
  const hit = data?.results?.find((r) => r.title && titleKey(r.title) === want);
  if (!hit) return null;
  return { work: hit, doi: hit.doi?.replace(/^https?:\/\/doi\.org\//i, "") ?? null };
}

const label = (url: string, fallback: string) => {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (host.endsWith("arxiv.org")) return "arXiv";
    return `${fallback} (${host})`;
  } catch {
    return fallback;
  }
};

/**
 * Every place we know the paper's PDF might be, best first. Nothing is guessed
 * from the title alone unless OpenAlex has a record with exactly that title.
 * Each candidate is still checked to really be a PDF when downloaded.
 */
export async function findPdfCandidates(
  m: PaperMetadata,
  page?: { html: string; url: string },
): Promise<{ candidates: PdfCandidate[]; doi: string | null }> {
  const list: PdfCandidate[] = [];
  const push = (urls: (string | null | undefined)[], via: string) => {
    for (const u of urls) if (u) list.push({ url: u, via: label(u, via) });
  };

  if (m.arxiv_id) push([`https://arxiv.org/pdf/${m.arxiv_id}`], "arXiv");
  for (const u of [page?.url, m.source_url]) if (u) push([knownPdfUrl(u)], "the paper's page");
  push([m.pdf_url], "the paper's page");
  if (page) push(pdfLinksFromHtml(page.html, page.url).slice(0, 3), "the paper's page");

  let doi = m.doi;
  const lookups: Promise<void>[] = [];
  if (doi) {
    lookups.push(openAlexByDoi(doi).then((w) => push(pdfLinksFromOpenAlex(w), "open-access copy")));
    lookups.push(s2ByDoi(doi).then((p) => push(pdfLinksFromSemanticScholar(p), "open-access copy")));
  } else if (m.arxiv_id) {
    // arXiv already gives the PDF; nothing else needed.
  } else if (m.title && m.title.length > 15) {
    lookups.push(
      openAlexByTitle(m.title).then((hit) => {
        if (!hit) return;
        doi = hit.doi;
        push(pdfLinksFromOpenAlex(hit.work), "open-access copy");
      }),
    );
  }
  await Promise.all(lookups);

  // arXiv first, then the paper's own page, then open-access copies found elsewhere.
  const rank = (c: PdfCandidate) => (c.via === "arXiv" ? 0 : c.via.startsWith("open-access") ? 2 : 1);
  const ordered = list.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map((x) => x.c);
  return { candidates: dedupeCandidates(ordered), doi };
}
