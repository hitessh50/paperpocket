/** Metadata returned by the resolver. Fields are null when not found — never guessed. */
export interface PaperMetadata {
  title: string | null;
  authors: string[];
  abstract: string | null;
  publication: string | null;
  publication_date: string | null;
  doi: string | null;
  arxiv_id: string | null;
  keywords: string[];
  source_url: string | null;
  pdf_url: string | null;
}

export interface ResolveResult {
  ok: boolean;
  /** Human-readable source, e.g. "Crossref", "arXiv", "page metadata". */
  source: string | null;
  metadata: PaperMetadata;
  /** The input pointed straight at a PDF. */
  isPdf: boolean;
  message?: string;
  /** Places the PDF may be downloaded from, best first. Each is checked to be a real PDF on download. */
  pdf_candidates?: { url: string; via: string }[];
}

export const emptyMetadata = (): PaperMetadata => ({
  title: null,
  authors: [],
  abstract: null,
  publication: null,
  publication_date: null,
  doi: null,
  arxiv_id: null,
  keywords: [],
  source_url: null,
  pdf_url: null,
});

/** Merge b into a, keeping a's non-empty values. */
export function mergeMetadata(a: PaperMetadata, b: Partial<PaperMetadata>): PaperMetadata {
  const out = { ...a };
  for (const [k, v] of Object.entries(b) as [keyof PaperMetadata, unknown][]) {
    const cur = out[k];
    const empty = cur == null || (Array.isArray(cur) && cur.length === 0) || cur === "";
    if (empty && v != null && !(Array.isArray(v) && v.length === 0) && v !== "") {
      (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}
