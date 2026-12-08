import "server-only";
import { extractArxivId, extractDoi, isHttpUrl } from "../normalize";
import { looksLikePaperMetadata, parseArxivAtom, parseCsl, parseHtmlMetadata } from "../parsers";
import { emptyMetadata, mergeMetadata, type PaperMetadata, type ResolveResult } from "../types";
import { FetchError, isPdfBytes, readLimited, safeFetch } from "./net";
import { findPdfCandidates } from "./findPdf";
import { extractPii, isChallengePage, isPostUrl, knownPdfUrl, linksFromPostHtml } from "../pdfLinks";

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

/** ScienceDirect links carry a "pii" instead of a DOI; Crossref maps one to the other. */
async function doiFromPii(raw: string): Promise<string | null> {
  const pii = extractPii(raw);
  if (!pii) return null;
  const res = await fetch(`https://api.crossref.org/works?filter=alternative-id:${pii}&rows=1&select=DOI`, {
    headers: { "User-Agent": "PaperPocket/1.0" },
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res?.ok) return null;
  const j = (await res.json().catch(() => null)) as { message?: { items?: { DOI?: string }[] } } | null;
  return j?.message?.items?.[0]?.DOI ?? null;
}

const fail = (message: string, partial?: Partial<PaperMetadata>): ResolveResult => ({
  ok: false,
  source: null,
  metadata: { ...emptyMetadata(), ...partial },
  isPdf: false,
  message,
});

/**
 * Resolve a DOI, arXiv id/link, paper webpage, direct PDF link or X/Twitter post,
 * and list every place the PDF can be downloaded from.
 */
export async function resolveInput(input: string): Promise<ResolveResult> {
  const raw = input.trim();
  if (isPostUrl(raw)) return resolvePost(raw);
  const page: { html?: string; url?: string } = {};
  const r = await resolveCore(raw, page);
  if (r.isPdf) {
    r.pdf_candidates = [{ url: r.metadata.pdf_url!, via: "the link you pasted" }];
    return r;
  }
  const known = isHttpUrl(raw) ? knownPdfUrl(raw) : null;
  if (!r.ok && !r.metadata.title && !r.metadata.doi && !r.metadata.arxiv_id && !known) return r;
  const found = await findPdfCandidates(
    r.metadata,
    page.html && page.url ? { html: page.html, url: page.url } : undefined,
  );
  const { doi } = found;
  let { candidates } = found;
  if (known && !candidates.some((c) => c.url === known)) {
    const at = candidates[0]?.via === "arXiv" ? 1 : 0;
    candidates = [...candidates.slice(0, at), { url: known, via: `the paper's page (${new URL(known).hostname.replace(/^www\./, "")})` }, ...candidates.slice(at)];
  }
  r.pdf_candidates = candidates;
  if (candidates[0]) r.metadata.pdf_url = candidates[0].url;
  // A DOI found by exact title match lets us fill in real details from the registry.
  if (doi && !r.metadata.doi) {
    const viaDoi = await resolveDoi(doi);
    if (viaDoi && viaDoi.title && r.metadata.title && viaDoi.title.toLowerCase() === r.metadata.title.toLowerCase()) {
      r.metadata = mergeMetadata(r.metadata, viaDoi);
      r.ok = true;
      r.source = r.source ? `${r.source} + DOI registry` : "DOI registry";
      r.message = undefined;
    }
  }
  return r;
}

/** An X/Twitter post: read its public embed, then follow the first link that leads to a paper. */
async function resolvePost(raw: string): Promise<ResolveResult> {
  const embed = await fetch(`https://publish.x.com/oembed?omit_script=1&url=${encodeURIComponent(raw)}`, {
    headers: { "User-Agent": "PaperPocket/1.0" },
    signal: AbortSignal.timeout(12000),
  }).catch(() => null);
  if (!embed?.ok) return fail("Couldn't read that post (it may be private or deleted). Paste the paper's link instead.");
  const html = ((await embed.json().catch(() => ({}))) as { html?: string }).html ?? "";
  const text = html.replace(/<[^>]+>/g, " ");
  const tries: string[] = [];
  const arx = extractArxivId(text);
  if (arx) tries.push(`arXiv:${arx}`);
  const doi = extractDoi(text);
  if (doi) tries.push(doi);
  for (const link of linksFromPostHtml(html).slice(0, 4)) {
    try {
      const { res, finalUrl } = await safeFetch(link, { timeoutMs: 8000 });
      void res.body?.cancel();
      if (!/^https?:\/\/(www\.)?(twitter|x)\.com\//i.test(finalUrl) && !tries.includes(finalUrl)) tries.push(finalUrl);
    } catch {
      /* skip dead links */
    }
  }
  for (const t of tries) {
    const r = await resolveInput(t).catch(() => null);
    if (r && (r.ok || r.isPdf)) {
      r.source = r.source ? `${r.source}, via the post` : "the post";
      return r;
    }
  }
  return fail("That post doesn't link to a paper we could find. Open the paper and share its link instead.");
}

async function resolveCore(raw: string, page: { html?: string; url?: string }): Promise<ResolveResult> {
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
  // Many publishers block automated page reads; when the link carries a DOI we can still go via the DOI.
  const viaDoiInstead = async (): Promise<ResolveResult | null> => {
    const d = doi ?? (await doiFromPii(raw));
    if (!d) return null;
    const m = await resolveDoi(d);
    return m ? { ok: true, source: "DOI registry (Crossref/DataCite)", metadata: { ...m, source_url: raw }, isPdf: false } : null;
  };
  let fetched: Awaited<ReturnType<typeof safeFetch>>;
  try {
    fetched = await safeFetch(raw, {
      headers: { Accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5" },
    });
  } catch (e) {
    const alt = await viaDoiInstead();
    if (alt) return alt;
    throw e;
  }
  const { res, finalUrl } = fetched;
  if (!res.ok) {
    void res.body?.cancel();
    const alt = await viaDoiInstead();
    if (alt) return alt;
    throw new FetchError(
      res.status === 403 || res.status === 401
        ? "That website blocks automatic lookups. Try the paper's DOI or arXiv link, or upload the PDF."
        : `The website answered with an error (${res.status}).`,
      502,
    );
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
  if (isChallengePage(html)) {
    const alt = await viaDoiInstead();
    if (alt) return alt;
    return fail("That website blocks automatic lookups. We'll still try its PDF link; if that fails, paste the arXiv link or upload the PDF.", {
      source_url: raw,
    });
  }
  page.html = html;
  page.url = finalUrl;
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
