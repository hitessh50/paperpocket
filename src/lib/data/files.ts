"use client";
import { CLOUD_ENABLED, STORAGE_BUCKET } from "../config";
import { db } from "../db/local";
import { nowIso } from "../db/ids";
import { supabase } from "../supabase/client";
import type { Paper } from "../types";
import { sha256Bytes } from "../sha256";

export async function cachePdf(paperId: string, blob: Blob) {
  await db().files.put({ paper_id: paperId, blob, size: blob.size, cached_at: nowIso() });
}

export async function hasLocalPdf(paperId: string) {
  return (await db().files.where("paper_id").equals(paperId).count()) > 0;
}

export class PdfUnavailableError extends Error {}

/** Load a paper's PDF from the device, downloading (and caching) it from the cloud if needed. */
export async function getPdfBlob(paper: Paper): Promise<Blob> {
  const local = await db().files.get(paper.id);
  if (local) return local.blob;
  if (!paper.pdf_storage_path) throw new PdfUnavailableError("This paper has no PDF attached.");
  const sb = supabase();
  if (!CLOUD_ENABLED || !sb) throw new PdfUnavailableError("The PDF is not stored on this device.");
  if (!navigator.onLine)
    throw new PdfUnavailableError("You're offline and this PDF hasn't been downloaded to this device yet.");
  const { data, error } = await sb.storage.from(STORAGE_BUCKET).download(paper.pdf_storage_path);
  if (error || !data) {
    throw new PdfUnavailableError(
      "Couldn't download the PDF. If you just added it on another device, it may still be uploading.",
    );
  }
  await cachePdf(paper.id, data);
  return data;
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  if (!globalThis.crypto?.subtle) return sha256Bytes(new Uint8Array(buf)); // plain-http pages
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function cachedFilesSummary() {
  let count = 0;
  let bytes = 0;
  await db().files.each((f) => {
    count++;
    bytes += f.size;
  });
  return { count, bytes };
}

/** Free device space (cloud mode only — in local mode the device copy is the only copy). */
export async function clearCachedPdfs() {
  if (!CLOUD_ENABLED) return;
  const pendingUploads = new Set(
    (await db().outbox.where("id").startsWith("upload:").toArray()).map((i) => i.key),
  );
  const all = await db().files.toArray();
  await db().files.bulkDelete(all.filter((f) => !pendingUploads.has(f.paper_id)).map((f) => f.paper_id));
}
