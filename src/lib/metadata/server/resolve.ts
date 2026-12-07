import "server-only";
import { extractArxivId, extractDoi, isHttpUrl } from "../normalize";
import { looksLikePaperMetadata, parseArxivAtom, parseCsl, parseHtmlMetadata } from "../parsers";
import { emptyMetadata, mergeMetadata, type PaperMetadata, type ResolveResult } from "../types";
import { FetchError, isPdfBytes, readLimited, safeFetch } from "./net";

export async function resolveDoi(doi: string): Promise<PaperMetadata | null> {
  const res = await fetch(`https://doi.org/${encodeURIComponent(doi).replace(/%2F/g, "/")}`, {
    headers: { Accept: "application/vnd.citationstyles.csl+json", "User-Agent": "PaperPocket/1.0" },
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res?.ok) return null;
  try {
    const m = parseCsl(await res.json());
    if (!m.title) return null;
    m.doi = m.doi ?? doi;
    const arxivFromDoi = doi.match(/^10\.48550\/arxiv\.(.+)$/i)?.[1];
    if (arxivFromDoi) {
      m.arxiv_id = arxivFromDoi;
      m.pdf_url = `https://arxiv.org/pdf/${arxivFromDoi}`;
    }
    return m;
  } catch {
    return null;
  }
}

export async function resolveArxiv(id: string): Promise<PaperMetadata | null> {
  const res = await fetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`, {
    headers: { "User-Agent": "PaperPocket/1.0" },
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res?.ok) return null;
  return parseArxivAtom(await res.text());
}

const fail = (message: string, partial?: Partial<PaperMetadata>): ResolveResult => ({
  ok: false,
  source: null,
  metadata: { ...emptyMetadata(), ...partial },
  isPdf: false,
  message,
});

/** Resolve a DOI, arXiv id/link, paper webpage URL or direct PDF URL. */
export async function resolveInput(input: string): Promise<ResolveResult> {
  const raw = input.trim();
  if (!raw) return fail("Paste a DOI, arXiv link, paper page or PDF link.");

  // 1. arXiv (link or identifier) → arXiv API, enriched by DOI when published.
  const arxivId = extractArxivId(raw);
  if (arxivId) {
    const m = await resolveArxiv(arxivId);
    if (m) {
      let merged = m;
      let source = "arXiv";
      if (m.doi) {
        const viaDoi = await resolveDoi(m.doi);
        if (viaDoi) {
          merged = mergeMetadata({ ...viaDoi, pdf_url: m.pdf_url, arxiv_id: m.arxiv_id, abstract: m.abstract ?? viaDoi.abstract }, m);
          source = "arXiv + Crossref";
        }
      }
      return { ok: true, source, metadata: merged, isPdf: false };
    }
    return fail("arXiv didn't return this paper. Check the identifier.", {
      arxiv_id: arxivId,
      pdf_url: `https://arxiv.org/pdf/${arxivId}`,
      source_url: `https://arxiv.org/abs/${arxivId}`,
    });
  }

  // 2. Bare DOI or doi.org link.
  const doi = extractDoi(raw);
  const isDoiOnly = doi && (!isHttpUrl(raw) || /(^|\.)doi\.org$/i.test(new URL(raw).hostname));
  if (doi && isDoiOnly) {
    const m = await resolveDoi(doi);
    if (m) return { ok: true, source: "DOI registry (Crossref/DataCite)", metadata: m, isPdf: false };
    return fail("No metadata was found for that DOI. You can fill in the details yourself.", { doi });
  }

  if (!isHttpUrl(raw)) return fail("That doesn't look like a DOI or a link.");

  // 3. A webpage or a PDF.
  const { res, finalUrl } = await safeFetch(raw, {
    headers: { Accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5" },
  });
  if (!res.ok) {
    void res.body?.cancel();
    throw new FetchError(`The website answered with an error (${res.status}).`, 502);
  }
  const type = res.headers.get("content-type") ?? "";
  const pdfResult = (): ResolveResult => ({
    ok: true,
    source: null,
    metadata: { ...emptyMetadata(), pdf_url: finalUrl, source_url: raw, doi: doi ?? null },
    isPdf: true,
  });
  if (type.includes("pdf")) {
    void res.body?.cancel();
    return pdfResult();
  }
  const bytes = await readLimited(res, 4 * 1024 * 1024).catch((e) => {
    // A big non-HTML body is most likely a mislabelled PDF.
    if (e instanceof FetchError && e.status === 413 && /\.pdf($|\?)/i.test(finalUrl)) return null;
    throw e;
  });
  if (!bytes || isPdfBytes(bytes)) return pdfResult();
  const html = new TextDecoder().decode(bytes);
  let m = parseHtmlMetadata(html, finalUrl);
  let source = "page metadata";
  const foundDoi = m.doi ?? doi;
  if (foundDoi) {
    const viaDoi = await resolveDoi(foundDoi);
    if (viaDoi) {
      m = mergeMetadata(viaDoi, m);
      m.source_url = finalUrl;
      source = "page + DOI registry";
    }
  }
  if (!looksLikePaperMetadata(m) && !foundDoi) {
    return {
      ok: false,
      source: null,
      metadata: { ...emptyMetadata(), title: m.title, source_url: finalUrl },
      isPdf: false,
      message: "This page doesn't publish academic metadata. Check the details below.",
    };
  }
  return { ok: true, source, metadata: m, isPdf: false };
}
