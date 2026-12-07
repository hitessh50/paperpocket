"use client";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { runsToPageText, type Run } from "./paragraphs";

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let modPromise: Promise<PdfjsModule> | null = null;

/** Lazy-load PDF.js (legacy build for broad Android WebView support). */
export function loadPdfjs(): Promise<PdfjsModule> {
  if (!modPromise) {
    modPromise = import("pdfjs-dist/legacy/build/pdf.mjs").then((m) => {
      m.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
      return m;
    });
  }
  return modPromise;
}

export async function openPdf(data: Blob | ArrayBuffer): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfjs();
  const buf = data instanceof Blob ? await data.arrayBuffer() : data;
  return pdfjs.getDocument({
    data: new Uint8Array(buf),
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    wasmUrl: "/pdfjs/wasm/",
    isEvalSupported: false,
  } as Parameters<PdfjsModule["getDocument"]>[0]).promise;
}

export async function pageRuns(page: PDFPageProxy): Promise<Run[]> {
  const content = await page.getTextContent();
  const runs: Run[] = [];
  for (const item of content.items) {
    if (!("str" in item)) continue;
    const t = item.transform as number[];
    runs.push({
      str: item.str,
      x: t[4],
      y: t[5],
      w: item.width,
      h: item.height || Math.hypot(t[2], t[3]),
      eol: item.hasEOL,
    });
  }
  return runs;
}

/** Extract every page's text as paragraphs. */
export async function extractPages(
  doc: PDFDocumentProxy,
  onProgress?: (done: number, total: number) => void,
): Promise<string[]> {
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    pages.push(runsToPageText(await pageRuns(page)));
    page.cleanup();
    onProgress?.(i, doc.numPages);
  }
  return pages;
}

export type { PDFDocumentProxy, PDFPageProxy };

export function closePdf(doc: PDFDocumentProxy) {
  return doc.loadingTask.destroy();
}
