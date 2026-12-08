import { describe, expect, it } from "vitest";
import {
  contextAround,
  hasUnlinkedMention,
  linkFirstMention,
  openLinkQuery,
  parseLinks,
  parseTags,
  renameLinks,
  safeFileName,
  uniqueTitle,
} from "@/lib/vault/links";
import { buildVaultIndex } from "@/lib/vault/index";

describe("wiki links", () => {
  it("parses targets, aliases, headings and embeds", () => {
    const l = parseLinks("See [[Attention]] and [[Transformers|the model]], [[Notes#Ideas]] ![[Figure 1]]");
    expect(l.map((x) => [x.target, x.alias, x.heading, x.embed])).toEqual([
      ["Attention", null, null, false],
      ["Transformers", "the model", null, false],
      ["Notes", null, "Ideas", false],
      ["Figure 1", null, null, true],
    ]);
  });
  it("ignores links in code", () => {
    expect(parseLinks("`[[nope]]`\n```\n[[nope]]\n```\n[[yes]]").map((l) => l.target)).toEqual(["yes"]);
  });
  it("renames links but keeps aliases and headings", () => {
    expect(renameLinks("[[old]] [[Old|x]] [[old#h]] [[older]]", "Old", "New")).toBe("[[New]] [[New|x]] [[New#h]] [[older]]");
  });
  it("finds and links unlinked mentions", () => {
    expect(hasUnlinkedMention("I read attention today", "Attention")).toBe(true);
    expect(hasUnlinkedMention("[[Attention]] only", "Attention")).toBe(false);
    expect(hasUnlinkedMention("attentions", "Attention")).toBe(false);
    expect(linkFirstMention("I read attention today", "Attention")).toBe("I read [[Attention|attention]] today");
  });
  it("detects an open [[ for autocomplete", () => {
    expect(openLinkQuery("see [[Att")).toBe("Att");
    expect(openLinkQuery("see [[Att]] x")).toBeNull();
    expect(openLinkQuery("no link")).toBeNull();
  });
  it("makes safe unique names", () => {
    expect(safeFileName('a/b: "c"?')).toBe("a b c");
    expect(uniqueTitle("Untitled", ["untitled", "Untitled 1"])).toBe("Untitled 2");
  });
  it("gives a line of context", () => {
    expect(contextAround("first\n- point about [[X]] here\nlast", 20)).toBe("point about [[X]] here");
  });
});

describe("tags", () => {
  it("parses Obsidian tags", () => {
    expect(parseTags("#idea and #ml/vision, not # heading, not #123, `#code`, url.com/#frag")).toEqual(["idea", "ml/vision"]);
  });
});

describe("vault index", () => {
  const notes = [
    { id: "n1", title: "Ideas", content: "Link [[Attention Is All You Need]] and [[Methods]] #ml", deleted_at: null },
    { id: "n2", title: "Methods", content: "Back to [[ideas]] and [[Nowhere]] #ml #stats", deleted_at: null },
    { id: "n3", title: "Gone", content: "[[Ideas]]", deleted_at: "x" },
  ];
  const papers = [
    { id: "p1", title: "Attention Is All You Need", deleted_at: null },
    { id: "p2", title: "Unlinked paper", deleted_at: null },
  ];
  const ix = buildVaultIndex(notes, papers);
  it("resolves notes and papers case-insensitively", () => {
    expect(ix.resolve("methods")?.id).toBe("n2");
    expect(ix.resolve("attention is all you need")?.kind).toBe("paper");
  });
  it("computes backlinks, ignoring deleted notes", () => {
    expect(ix.backlinks("n1").map((b) => b.noteId)).toEqual(["n2"]);
    expect(ix.backlinks("p1").map((b) => b.noteId)).toEqual(["n1"]);
  });
  it("tracks unresolved links and tags", () => {
    expect(ix.missing("n2")).toEqual(["Nowhere"]);
    expect(ix.tags.map(([t, ids]) => [t, ids.length])).toEqual([["ml", 2], ["stats", 1]]);
  });
  it("builds a graph, with local focus", () => {
    const g = ix.graph({ papers: true, tags: false });
    expect(g.nodes.map((n) => n.id).sort()).toEqual(["missing:nowhere", "n1", "n2", "p1", "p2"].sort());
    expect(g.edges).toHaveLength(3);
    const local = ix.graph({ focus: "p1", depth: 1 });
    expect(local.nodes.map((n) => n.id).sort()).toEqual(["n1", "p1"]);
  });
});

import { toggleTask } from "@/lib/vault/markdown";
import { maskCode } from "@/lib/vault/links";
describe("task checkboxes", () => {
  it("toggles the n-th task, skipping code", () => {
    const md = "- [ ] one\n```\n- [ ] code\n```\n- [x] two\n1. [ ] three";
    expect(toggleTask(md, maskCode(md), 0)).toBe(md.replace("- [ ] one", "- [x] one"));
    expect(toggleTask(md, maskCode(md), 1)).toBe(md.replace("- [x] two", "- [ ] two"));
    expect(toggleTask(md, maskCode(md), 2)).toBe(md.replace("1. [ ] three", "1. [x] three"));
  });
});

import { buildVaultFiles } from "@/lib/vault/obsidian";
describe("Obsidian export", () => {
  const base = { user_id: "u", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z", deleted_at: null };
  const paper = {
    ...base,
    id: "p1",
    title: "Attention: Is All You Need?",
    authors: ["A. Vaswani"],
    abstract: "We propose…",
    publication: "NeurIPS",
    publication_date: "2017",
    doi: "10.1/x",
    source_url: null,
    reading_status: "reading",
  } as never;
  const vault = [
    { ...base, id: "n1", title: "Ideas", content: "See [[Attention: Is All You Need?]] and [[Daily|today]]", day: null, pinned: false },
    { ...base, id: "n2", title: "Daily", content: "x", day: "2026-12-08", pinned: false },
  ];
  const hl = { ...base, id: "h1", paper_id: "p1", page_number: 3, selected_text: "scaled  dot", annotation: "key idea" } as never;
  const ai = { ...base, id: "a1", paper_id: "p1", note_type: "ai", content: "", content_text: "Because…", page_number: 3, selected_text: "x", source: "Claude" } as never;
  const { files } = buildVaultFiles(
    { papers: [paper], notes: [ai], highlights: [hl], vault, tagsByPaper: new Map([["p1", ["deep learning"]]]) },
    (h) => h,
  );
  it("writes notes, daily notes and papers with safe file names", () => {
    expect(Object.keys(files).sort()).toEqual([
      "PaperPocket/Daily/Daily.md",
      "PaperPocket/Notes/Ideas.md",
      "PaperPocket/Papers/Attention Is All You Need.md",
    ]);
  });
  it("rewrites links to the exported file names, keeping the shown text", () => {
    expect(files["PaperPocket/Notes/Ideas.md"]).toContain("[[Attention Is All You Need|Attention: Is All You Need?]]");
    expect(files["PaperPocket/Notes/Ideas.md"]).toContain("[[Daily|today]]");
  });
  it("puts details, tags, highlights and labelled AI answers in the paper note", () => {
    const md = files["PaperPocket/Papers/Attention Is All You Need.md"];
    expect(md).toContain('doi: "10.1/x"');
    expect(md).toContain("  - deep-learning");
    expect(md).toContain("> scaled dot\n> — p. 3");
    expect(md).toContain("> [!quote] Claude · about p. 3");
    expect(md).toContain("not my own notes");
  });
});
