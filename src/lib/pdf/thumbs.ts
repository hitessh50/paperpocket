"use client";
import { db } from "../db/local";
import { nowIso } from "../db/ids";
import { closePdf, openPdf } from "./pdfjs";

/**
 * Cover thumbnails: page 1 of the paper's own PDF, rendered small and kept on
 * this device. Made lazily, one at a time, only for PDFs already on the device
 * (never triggers a download).
 */
const THUMB_WIDTH = 360;
const queue: string[] = [];
const failed = new Set<string>();
let running = false;

export function requestThumb(paperId: string) {
  if (failed.has(paperId) || queue.includes(paperId)) return;
  queue.push(paperId);
  // Off the current tick: callers may be inside a reactive (read-only) query.
  setTimeout(() => void drain(), 0);
}

async function drain() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const id = queue.shift()!;
      try {
        await makeThumb(id);
      } catch {
        failed.add(id); // don't retry a broken PDF on every render
      }
    }
  } finally {
    running = false;
  }
}

async function makeThumb(paperId: string) {
  const d = db();
  if (await d.thumbs.get(paperId)) return;
  const file = await d.files.get(paperId);
  if (!file) return;
  const doc = await openPdf(file.blob);
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: THUMB_WIDTH / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport } as Parameters<typeof page.render>[0]).promise;
    const data_url = canvas.toDataURL("image/jpeg", 0.8);
    // The database may have been switched (sign-out) while rendering.
    if (db() === d) await d.thumbs.put({ paper_id: paperId, data_url, made_at: nowIso() });
  } finally {
    closePdf(doc);
  }
}
