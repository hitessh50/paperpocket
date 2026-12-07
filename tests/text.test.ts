import { describe, expect, it } from "vitest";
import { runsToPageText, type Run } from "@/lib/pdf/paragraphs";
import { findRanges, searchPages } from "@/lib/pdf/textmatch";

const line = (str: string, y: number, x = 72, w = 400, h = 10): Run => ({ str, x, y, w, h, eol: true });

describe("paragraph reconstruction", () => {
  it("joins wrapped lines and splits on vertical gaps", () => {
    const text = runsToPageText([
      line("The quick brown fox jumps over the lazy dog and keeps", 700),
      line("running across the field until it is far away.", 688, 72, 300),
      line("A second paragraph starts after a larger gap and", 660),
      line("continues on the next line.", 648, 72, 200),
    ]);
    expect(text.split("\n\n")).toEqual([
      "The quick brown fox jumps over the lazy dog and keeps running across the field until it is far away.",
      "A second paragraph starts after a larger gap and continues on the next line.",
    ]);
  });
  it("de-hyphenates words split across lines", () => {
    const text = runsToPageText([line("We study repre-", 700), line("sentations of data.", 688, 72, 150)]);
    expect(text).toBe("We study representations of data.");
  });
  it("merges runs on the same baseline", () => {
    const text = runsToPageText([
      { str: "Hello", x: 72, y: 700, w: 30, h: 10, eol: false },
      { str: "world", x: 106, y: 700, w: 30, h: 10, eol: true },
    ]);
    expect(text).toBe("Hello world");
  });
});

describe("text matching", () => {
  it("is tolerant to whitespace and case", () => {
    expect(findRanges("Self-attention   is\nall you need", "is all you")).toEqual([[17, 27]]);
    expect(findRanges("A (special) case", "(special)")).toEqual([[2, 11]]);
  });
  it("returns page hits with snippets", () => {
    const hits = searchPages(["nothing here", "the transformer model", "a transformer again"], "Transformer");
    expect(hits.map((h) => h.page)).toEqual([2, 3]);
    const h = hits[0];
    expect(h.snippet.slice(h.start, h.end).toLowerCase()).toBe("transformer");
  });
});
