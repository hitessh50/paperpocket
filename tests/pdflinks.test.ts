import { describe, expect, it } from "vitest";
import {
  dedupeCandidates,
  extractPii,
  isChallengePage,
  isPostUrl,
  knownPdfUrl,
  linksFromPostHtml,
  pdfLinksFromHtml,
  pdfLinksFromOpenAlex,
  pdfLinksFromSemanticScholar,
  titleKey,
} from "@/lib/metadata/pdfLinks";

describe("knownPdfUrl", () => {
  it.each([
    ["https://openreview.net/forum?id=abc123", "https://openreview.net/pdf?id=abc123"],
    ["https://aclanthology.org/2023.acl-long.1/", "https://aclanthology.org/2023.acl-long.1.pdf"],
    [
      "https://proceedings.neurips.cc/paper_files/paper/2017/hash/3f5ee243547dee91fbd053c1c4a845aa-Abstract.html",
      "https://proceedings.neurips.cc/paper_files/paper/2017/file/3f5ee243547dee91fbd053c1c4a845aa-Paper.pdf",
    ],
    ["https://proceedings.mlr.press/v202/kim23a.html", "https://proceedings.mlr.press/v202/kim23a/kim23a.pdf"],
    [
      "https://openaccess.thecvf.com/content/CVPR2023/html/X_Title_CVPR_2023_paper.html",
      "https://openaccess.thecvf.com/content/CVPR2023/papers/X_Title_CVPR_2023_paper.pdf",
    ],
    ["https://www.biorxiv.org/content/10.1101/2023.01.01.522v2", "https://www.biorxiv.org/content/10.1101/2023.01.01.522v2.full.pdf"],
    ["https://link.springer.com/article/10.1007/s11263-015-0816-y", "https://link.springer.com/content/pdf/10.1007/s11263-015-0816-y.pdf"],
    ["https://www.nature.com/articles/s41586-021-03819-2", "https://www.nature.com/articles/s41586-021-03819-2.pdf"],
    ["https://www.mdpi.com/2073-4441/15/3/123/htm", "https://www.mdpi.com/2073-4441/15/3/123/pdf"],
    ["https://www.ncbi.nlm.nih.gov/pmc/articles/PMC1234567/", "https://pmc.ncbi.nlm.nih.gov/articles/PMC1234567/pdf/"],
  ])("%s", (inp, out) => expect(knownPdfUrl(inp)).toBe(out));
  it("returns null for unknown sites", () => {
    expect(knownPdfUrl("https://example.com/paper")).toBeNull();
    expect(knownPdfUrl("not a url")).toBeNull();
  });
});

describe("pdfLinksFromHtml", () => {
  const html = `<html><head>
    <meta name="citation_pdf_url" content="/content/paper.pdf">
    <link rel="alternate" type="application/pdf" href="https://cdn.example.org/alt.pdf">
  </head><body>
    <a href="/files/main.pdf">Download PDF</a>
    <a href="/files/supplement.pdf">Supplementary PDF</a>
    <a href="/about">About</a>
    <a href="mailto:x@y.z">PDF by mail</a>
  </body></html>`;
  it("uses the PDF the page names itself, without guessing from links", () => {
    expect(pdfLinksFromHtml(html, "https://journal.example.org/article/1")).toEqual([
      "https://journal.example.org/content/paper.pdf",
      "https://cdn.example.org/alt.pdf",
    ]);
  });
  it("otherwise takes this site's PDF links (and arXiv), skipping supplements and other sites", () => {
    const page = `<a href="/files/main.pdf">Download PDF</a>
      <a href="/files/supplement.pdf">Supplementary PDF</a>
      <a href="https://static-content.springer.com/esm/x/MOESM1.pdf">ESM</a>
      <a href="https://elsewhere.org/other.pdf">Related PDF</a>
      <a href="https://arxiv.org/pdf/2101.00001">[PDF]</a>
      <a href="/about">About</a>`;
    expect(pdfLinksFromHtml(page, "https://lab.example.org/project")).toEqual([
      "https://lab.example.org/files/main.pdf",
      "https://arxiv.org/pdf/2101.00001",
    ]);
  });
  it("decodes HTML entities in links", () => {
    expect(pdfLinksFromHtml(`<a href="/get?id=1&amp;type=pdf">PDF</a>`, "https://a.org/")).toEqual(["https://a.org/get?id=1&type=pdf"]);
  });
});

describe("open-access APIs", () => {
  it("reads OpenAlex locations and arXiv copies", () => {
    expect(
      pdfLinksFromOpenAlex({
        best_oa_location: { pdf_url: "https://oa.example/p.pdf" },
        locations: [
          { pdf_url: "https://oa.example/p.pdf" },
          { pdf_url: null, landing_page_url: "https://arxiv.org/abs/1706.03762" },
        ],
      }),
    ).toEqual(["https://oa.example/p.pdf", "https://arxiv.org/pdf/1706.03762"]);
    expect(pdfLinksFromOpenAlex(null)).toEqual([]);
  });
  it("reads Semantic Scholar openAccessPdf and arXiv id", () => {
    expect(pdfLinksFromSemanticScholar({ openAccessPdf: { url: "https://x.org/a.pdf" }, externalIds: { ArXiv: "2101.00001" } })).toEqual([
      "https://x.org/a.pdf",
      "https://arxiv.org/pdf/2101.00001",
    ]);
  });
});

describe("posts and helpers", () => {
  it("recognises X/Twitter post links", () => {
    expect(isPostUrl("https://x.com/someone/status/1234567890")).toBe(true);
    expect(isPostUrl("https://twitter.com/someone/status/1234567890?s=20")).toBe(true);
    expect(isPostUrl("https://x.com/someone")).toBe(false);
  });
  it("pulls outside links from an embed, skipping X's own", () => {
    const html = `<blockquote><p>New paper! <a href="https://t.co/abc">https://t.co/abc</a> <a href="https://twitter.com/hashtag/ML">#ML</a></p>&mdash; A (@a) <a href="https://twitter.com/a/status/1">Dec 1</a></blockquote>`;
    expect(linksFromPostHtml(html)).toEqual(["https://t.co/abc"]);
  });
  it("dedupes arXiv versions and http/https", () => {
    const out = dedupeCandidates([
      { url: "https://arxiv.org/pdf/1706.03762", via: "arXiv" },
      { url: "https://arxiv.org/pdf/1706.03762v7", via: "open-access copy" },
      { url: "http://a.org/p.pdf", via: "x" },
      { url: "https://a.org/p.pdf", via: "y" },
    ]);
    expect(out.map((c) => c.url)).toEqual(["https://arxiv.org/pdf/1706.03762", "http://a.org/p.pdf"]);
  });
  it("normalises titles for exact matching", () => {
    expect(titleKey("Attention Is All You Need!")).toBe(titleKey("attention is all  you need"));
  });
});

describe("blocked sites", () => {
  it("spots bot-check pages", () => {
    expect(isChallengePage("<html><title>Verifying your browser | OpenReview</title>")).toBe(true);
    expect(isChallengePage("<title>Just a moment...</title>")).toBe(true);
    expect(isChallengePage("<title>Attention Is All You Need</title>")).toBe(false);
  });
  it("reads ScienceDirect pii", () => {
    expect(extractPii("https://www.sciencedirect.com/science/article/pii/S0893608014002135")).toBe("S0893608014002135");
    expect(extractPii("https://www.sciencedirect.com/science/article/abs/pii/S089360801400213X?via%3Dihub")).toBe("S089360801400213X");
    expect(extractPii("https://example.com/pii/S123")).toBeNull();
  });
});
