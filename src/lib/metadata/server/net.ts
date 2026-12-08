import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const UA = "PaperPocket/1.0 (personal research reader; metadata lookup)";

function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7));
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
}

/** Reject URLs that point at the server's own network (SSRF protection). */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchError("That doesn't look like a valid link.", 400);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new FetchError("Only http(s) links are supported.", 400);
  if (url.username || url.password) throw new FetchError("Links with credentials are not allowed.", 400);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal"))
    throw new FetchError("That address is not allowed.", 400);
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new FetchError("Couldn't reach that website.", 502);
  if (addrs.some((a) => isPrivateIp(a.address))) throw new FetchError("That address is not allowed.", 400);
  return url;
}

export class FetchError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

/** fetch() that re-validates every redirect hop and enforces a timeout. */
export async function safeFetch(
  raw: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<{ res: Response; finalUrl: string }> {
  let current = raw;
  const { timeoutMs = 15000, ...rest } = init;
  for (let hop = 0; hop < 6; hop++) {
    const url = await assertPublicUrl(current);
    const res = await fetch(url, {
      ...rest,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": UA, ...(rest.headers as Record<string, string>) },
    }).catch((e: Error) => {
      throw new FetchError(e.name === "TimeoutError" ? "The website took too long to respond." : "Couldn't reach that website.");
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location")!, url).toString();
      continue;
    }
    return { res, finalUrl: url.toString() };
  }
  throw new FetchError("Too many redirects.");
}

/** Read a body up to `limit` bytes. */
export async function readLimited(res: Response, limit: number): Promise<Uint8Array> {
  const len = Number(res.headers.get("content-length") || 0);
  if (len > limit) throw new FetchError(`The file is too large (max ${Math.round(limit / 1048576)} MB).`, 413);
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read().catch((e: Error) => {
      throw new FetchError(
        e.name === "TimeoutError" || e.name === "AbortError" ? "The download took too long." : "The download was interrupted.",
        504,
      );
    });
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      void reader.cancel();
      throw new FetchError(`The file is too large (max ${Math.round(limit / 1048576)} MB).`, 413);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

export const isPdfBytes = (b: Uint8Array) =>
  b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF
