"use client";
import { authHeader } from "./supabase/client";
import type { ResolveResult } from "./metadata/types";

export class ApiError extends Error {}

async function errorFrom(res: Response) {
  const body = await res.json().catch(() => null);
  return new ApiError((body as { error?: string } | null)?.error ?? `Request failed (${res.status})`);
}

function offlineGuard() {
  if (!navigator.onLine) throw new ApiError("You're offline. Connect to look up papers online, or enter the details yourself.");
}

export async function resolveMetadata(input: string): Promise<ResolveResult> {
  offlineGuard();
  const res = await fetch("/api/metadata", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify({ input }),
  }).catch(() => {
    throw new ApiError("Couldn't reach the server.");
  });
  if (!res.ok) throw await errorFrom(res);
  return res.json();
}

export async function downloadPdf(url: string): Promise<Blob> {
  offlineGuard();
  const res = await fetch("/api/fetch-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify({ url }),
  }).catch(() => {
    throw new ApiError("Couldn't reach the server.");
  });
  if (!res.ok) throw await errorFrom(res);
  return res.blob();
}

export interface PdfSource {
  url: string;
  via: string;
}

/**
 * Tries each source in order until one returns a real PDF (the server checks the
 * bytes). Throws with the last reason when none works.
 */
export async function downloadFirstPdf(
  sources: PdfSource[],
  onTry?: (s: PdfSource, i: number) => void,
): Promise<{ blob: Blob; source: PdfSource }> {
  let last: Error | null = null;
  for (let i = 0; i < sources.length; i++) {
    onTry?.(sources[i], i);
    try {
      return { blob: await downloadPdf(sources[i].url), source: sources[i] };
    } catch (e) {
      // Keep the first failure's reason: it's from the best source.
      last ??= e as Error;
      if (!navigator.onLine) break;
    }
  }
  throw last ?? new ApiError("No PDF link was found for this paper.");
}
