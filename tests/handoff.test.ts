import { describe, expect, it } from "vitest";
import { buildPrompt, LIMITS, PROVIDERS } from "@/lib/ai/handoff";

const paper = {
  title: "Attention Is All You Need",
  authors: ["Ashish Vaswani", "Noam Shazeer", "Niki Parmar", "Jakob Uszkoreit"],
  publication: "NeurIPS",
  publication_date: "2017-06-12",
  doi: null,
  arxiv_id: "1706.03762",
  abstract: "The dominant sequence transduction models are based on recurrent networks.",
  source_url: null,
};

describe("AI hand-off prompts", () => {
  it("explains a passage with page and paper context", () => {
    const p = buildPrompt({ paper, kind: "explain", page: 4, passage: "Scaled   dot-product\nattention" });
    expect(p).toContain("explain this passage (page 4)");
    expect(p).toContain('"Attention Is All You Need"');
    expect(p).toContain("https://arxiv.org/abs/1706.03762");
    expect(p).toContain("Scaled dot-product attention");
    expect(p).toMatch(/don't invent/i);
  });
  it("summarises from the abstract and link", () => {
    const p = buildPrompt({ paper, kind: "summary" });
    expect(p).toContain("Abstract:");
    expect(p).toContain("The dominant sequence transduction");
  });
  it("includes the user's question", () => {
    const p = buildPrompt({ paper, kind: "question", question: "Why divide by sqrt(d_k)?", passage: "softmax(QK^T/sqrt(d_k))V", page: 4 });
    expect(p).toContain("Why divide by sqrt(d_k)?");
    expect(p).toContain("Relevant passage (page 4)");
  });
  it("keeps prompts short enough for a URL", () => {
    const huge = "word ".repeat(20000);
    const p = buildPrompt({ paper: { ...paper, abstract: huge }, kind: "question", question: huge, passage: huge, page: 1 });
    expect(p).toContain("[truncated]");
    expect(p.length).toBeLessThan(LIMITS.passage + LIMITS.question + 1500);
    expect(PROVIDERS.chatgpt.url(p).length).toBeLessThan(16000);
  });
  it("builds provider links with the prompt prefilled", () => {
    expect(PROVIDERS.chatgpt.url("hi there")).toBe("https://chatgpt.com/?q=hi%20there");
    expect(PROVIDERS.claude.url("hi there")).toBe("https://claude.ai/new?q=hi%20there");
  });
});
