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
