import { describe, expect, it } from "vitest";
import { apa, bibtex, splitName } from "../src/lib/cite";

const attention = {
  title: "Attention Is All You Need",
  authors: ["Ashish Vaswani", "Noam Shazeer", "Niki Parmar"],
  publication: null,
  publication_date: "2017-06-12",
  doi: null,
  arxiv_id: "1706.03762",
  source_url: "https://arxiv.org/abs/1706.03762",
};

describe("citations", () => {
  it("splits names, including 'Last, First' and particles", () => {
    expect(splitName("Ashish Vaswani")).toEqual({ last: "Vaswani", given: ["Ashish"] });
    expect(splitName("LeCun, Yann")).toEqual({ last: "LeCun", given: ["Yann"] });
    expect(splitName("Ludwig van Beethoven").last).toBe("van Beethoven");
  });

  it("formats APA", () => {
    expect(apa(attention)).toBe(
      "Vaswani, A., Shazeer, N., & Parmar, N. (2017). Attention Is All You Need. arXiv. https://arxiv.org/abs/1706.03762",
    );
    expect(
      apa({ ...attention, authors: ["Yann LeCun"], publication: "Nature", doi: "10.1038/nature14539", publication_date: "2015" }),
    ).toBe("LeCun, Y. (2015). Attention Is All You Need. Nature. https://doi.org/10.1038/nature14539");
  });

  it("never invents a year or authors", () => {
    const c = apa({ ...attention, authors: [], publication_date: null, arxiv_id: null, source_url: null });
    expect(c).toBe("Attention Is All You Need. (n.d.).");
  });

  it("formats BibTeX for arXiv preprints and journal papers", () => {
    const b = bibtex(attention);
    expect(b).toContain("@misc{vaswani2017attention,");
    expect(b).toContain("author = {Vaswani, Ashish and Shazeer, Noam and Parmar, Niki}");
    expect(b).toContain("eprint = {1706.03762}");
    const j = bibtex({ ...attention, publication: "Nature & Co", doi: "10.1/x" });
    expect(j).toContain("@article{");
    expect(j).toContain("journal = {Nature \\& Co}");
    expect(j).toContain("doi = {10.1/x}");
  });
});
