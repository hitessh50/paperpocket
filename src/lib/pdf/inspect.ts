"use client";
import { extractArxivId, extractDoi, normalizeDate } from "../metadata/normalize";
import { closePdf, openPdf, pageRuns } from "./pdfjs";
import { runsToPageText } from "./paragraphs";

export interface PdfInspection {
  pageCount: number;
  /** Title from the PDF's document properties, if it looks genuine. */
  infoTitle: string | null;
  infoAuthors: string[];
  infoDate: string | null;
  /** The largest-font text on page 1 — a hint the user confirms, not a fact. */
  firstPageTitleGuess: string | null;
  doi: string | null;
  arxivId: string | null;
}

const JUNK_TITLE = /^(untitled|microsoft (word|powerpoint)|document\d*|paper|manuscript|main|draft)\b|\.(docx?|tex|dvi|pdf|indd)$/i;

/** Read metadata hints from a PDF file: properties, DOI / arXiv id on the first pages. */
export async function inspectPdf(blob: Blob): Promise<PdfInspection> {
  const doc = await openPdf(blob);
  try {
    const meta = await doc.getMetadata().catch(() => null);
    const info = (meta?.info ?? {}) as Record<string, unknown>;
    const rawTitle = typeof info.Title === "string" ? info.Title.trim() : "";
    const rawAuthor = typeof info.Author === "string" ? info.Author.trim() : "";
    const infoTitle = rawTitle.length > 8 && !JUNK_TITLE.test(rawTitle) ? rawTitle : null;
    const infoAuthors =
      rawAuthor && !/^(user|admin|author|owner)$/i.test(rawAuthor)
        ? rawAuthor.split(/\s*(?:;|,\s*(?=[A-Z][a-z]+\s)|\band\b)\s*/).filter((a) => a.length > 2)
        : [];
    const infoDate =
      typeof info.CreationDate === "string" ? normalizeDate(info.CreationDate.replace(/^D:/, "").slice(0, 4)) : null;

    let text = "";
    let firstPageTitleGuess: string | null = null;
    for (let i = 1; i <= Math.min(2, doc.numPages); i++) {
      const page = await doc.getPage(i);
      const runs = await pageRuns(page);
      text += runsToPageText(runs) + "\n";
      if (i === 1) {
        // Largest font on the top half of page 1 is usually the title.
        const view = page.view;
        const top = runs.filter((r) => r.y > (view[3] - view[1]) * 0.45 && r.str.trim().length > 1);
        const maxH = Math.max(0, ...top.map((r) => r.h));
        if (maxH > 0) {
          const guess = top
            .filter((r) => r.h >= maxH * 0.92)
            .map((r) => r.str)
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
          if (guess.length >= 10 && guess.length <= 300 && !/^arxiv/i.test(guess)) firstPageTitleGuess = guess;
        }
      }
      page.cleanup();
    }
    return {
      pageCount: doc.numPages,
      infoTitle,
      infoAuthors,
      infoDate,
      firstPageTitleGuess,
      doi: extractDoi(text),
      arxivId: extractArxivId(text.match(/arXiv:\s*[\w./-]+/i)?.[0] ?? null),
    };
  } finally {
    void closePdf(doc);
  }
}
