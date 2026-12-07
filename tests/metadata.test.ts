import { describe, expect, it } from "vitest";
import { extractArxivId, extractDoi, normalizeDate, cleanText } from "@/lib/metadata/normalize";
import { parseArxivAtom, parseCsl, parseHtmlMetadata, looksLikePaperMetadata } from "@/lib/metadata/parsers";
import { emptyMetadata, mergeMetadata } from "@/lib/metadata/types";

describe("identifier extraction", () => {
  it("finds DOIs in URLs, prose and PDF text", () => {
    expect(extractDoi("https://doi.org/10.1038/nature14539")).toBe("10.1038/nature14539");
    expect(extractDoi("doi: 10.1145/3292500.3330701.")).toBe("10.1145/3292500.3330701");
    expect(extractDoi("https://dl.acm.org/doi/10.1145/3292500.3330701")).toBe("10.1145/3292500.3330701");
    expect(extractDoi("See (10.1000/XYZ123), more")).toBe("10.1000/xyz123");
    expect(extractDoi("no identifier here")).toBeNull();
  });
  it("finds arXiv ids only in arXiv contexts", () => {
    expect(extractArxivId("https://arxiv.org/abs/1706.03762v5")).toBe("1706.03762");
    expect(extractArxivId("https://arxiv.org/pdf/2301.12345")).toBe("2301.12345");
    expect(extractArxivId("arXiv:2106.09685")).toBe("2106.09685");
    expect(extractArxivId("2106.09685")).toBe("2106.09685");
    expect(extractArxivId("https://arxiv.org/abs/hep-th/9901001")).toBe("hep-th/9901001");
    expect(extractArxivId("version 1706.03762 of a report")).toBeNull();
  });
  it("normalises dates without inventing precision", () => {
    expect(normalizeDate("2023-5-4")).toBe("2023-05-04");
    expect(normalizeDate("2023/05")).toBe("2023-05");
    expect(normalizeDate("May 2021")).toBe("2021");
    expect(normalizeDate("2017-06-12T17:57:34Z")).toBe("2017-06-12");
    expect(normalizeDate("soon")).toBeNull();
  });
  it("strips JATS markup", () => {
    expect(cleanText("<jats:title>Abstract</jats:title><jats:p>Deep &amp; wide</jats:p>")).toBe("Deep & wide");
  });
});

describe("CSL-JSON (Crossref/DataCite)", () => {
  it("maps fields", () => {
    const m = parseCsl({
      title: "Deep learning",
      author: [{ given: "Yann", family: "LeCun" }, { literal: "Consortium X" }],
      "container-title": "Nature",
      issued: { "date-parts": [[2015, 5, 27]] },
      DOI: "10.1038/NATURE14539",
      subject: ["Multidisciplinary"],
      abstract: "<jats:p>Hello</jats:p>",
    });
    expect(m.title).toBe("Deep learning");
    expect(m.authors).toEqual(["Yann LeCun", "Consortium X"]);
    expect(m.publication).toBe("Nature");
    expect(m.publication_date).toBe("2015-05-27");
    expect(m.doi).toBe("10.1038/nature14539");
    expect(m.keywords).toEqual(["Multidisciplinary"]);
    expect(m.abstract).toBe("Hello");
  });
  it("leaves unknown fields empty", () => {
    const m = parseCsl({ title: "Only a title" });
    expect(m.authors).toEqual([]);
    expect(m.publication_date).toBeNull();
    expect(m.abstract).toBeNull();
  });
});

describe("arXiv Atom", () => {
  const xml = `<feed><entry><id>http://arxiv.org/abs/1706.03762v7</id><published>2017-06-12T17:57:34Z</published>
    <title>Attention Is All
      You Need</title><summary>  The dominant models...  </summary>
    <author><name>Ashish Vaswani</name></author><author><name>Noam Shazeer</name></author>
    <arxiv:doi>10.48550/arXiv.1706.03762</arxiv:doi>
    <category term="cs.CL"/><category term="cs.LG"/></entry></feed>`;
  it("parses an entry", () => {
    const m = parseArxivAtom(xml)!;
    expect(m.title).toBe("Attention Is All You Need");
    expect(m.authors).toEqual(["Ashish Vaswani", "Noam Shazeer"]);
    expect(m.arxiv_id).toBe("1706.03762");
    expect(m.pdf_url).toBe("https://arxiv.org/pdf/1706.03762");
    expect(m.publication_date).toBe("2017-06-12");
    expect(m.keywords).toEqual(["cs.CL", "cs.LG"]);
  });
  it("returns null for an error feed", () => {
    expect(parseArxivAtom("<feed></feed>")).toBeNull();
  });
});

describe("HTML citation meta tags", () => {
  const html = `<html><head><title>Site</title>
    <meta name="citation_title" content="A Study of Things &amp; Stuff">
    <meta name="citation_author" content="Doe, Jane"><meta name="citation_author" content="John Smith">
    <meta name="citation_journal_title" content="Journal of Tests">
    <meta name="citation_publication_date" content="2020/03/01">
    <meta name="citation_doi" content="10.1234/jt.2020.1">
    <meta name="citation_pdf_url" content="/content/paper.pdf">
    <meta name="citation_keywords" content="testing; parsing">
  </head></html>`;
  it("extracts Highwire tags", () => {
    const m = parseHtmlMetadata(html, "https://example.org/article/1");
    expect(m.title).toBe("A Study of Things & Stuff");
    expect(m.authors).toEqual(["Jane Doe", "John Smith"]);
    expect(m.publication).toBe("Journal of Tests");
    expect(m.publication_date).toBe("2020-03-01");
    expect(m.doi).toBe("10.1234/jt.2020.1");
    expect(m.pdf_url).toBe("https://example.org/content/paper.pdf");
    expect(m.keywords).toEqual(["testing", "parsing"]);
    expect(looksLikePaperMetadata(m)).toBe(true);
  });
  it("does not treat a plain web page as a paper", () => {
    const m = parseHtmlMetadata("<title>My blog</title>", "https://blog.example");
    expect(m.title).toBe("My blog");
    expect(looksLikePaperMetadata(m)).toBe(false);
  });
});

describe("mergeMetadata", () => {
  it("keeps existing values and fills gaps", () => {
    const a = { ...emptyMetadata(), title: "A", authors: [] };
    const out = mergeMetadata(a, { title: "B", authors: ["X"], abstract: "" });
    expect(out.title).toBe("A");
    expect(out.authors).toEqual(["X"]);
    expect(out.abstract).toBeNull();
  });
});
