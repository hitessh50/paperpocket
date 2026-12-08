import { MAX_PDF_BYTES } from "@/lib/config";
import { FetchError, isPdfBytes, readLimited, safeFetch } from "@/lib/metadata/server/net";
import { requireUser } from "../_auth";

export const maxDuration = 120;

/** Downloads a PDF on the user's behalf (browsers can't fetch most publisher PDFs due to CORS). */
export async function POST(req: Request) {
  const denied = await requireUser(req);
  if (denied) return denied;
  const { url } = (await req.json().catch(() => ({}))) as { url?: string };
  if (!url) return Response.json({ error: "Missing link." }, { status: 400 });
  try {
    const { res } = await safeFetch(url, { headers: { Accept: "application/pdf,*/*;q=0.5" }, timeoutMs: 100000 });
    if (!res.ok) throw new FetchError(`The website answered with an error (${res.status}).`);
    const bytes = await readLimited(res, MAX_PDF_BYTES);
    if (!isPdfBytes(bytes)) {
      throw new FetchError(
        "That link didn't return a PDF. The publisher may require a login. Download it and upload the file instead.",
        415,
      );
    }
    return new Response(bytes as unknown as BodyInit, {
      headers: { "Content-Type": "application/pdf", "Content-Length": String(bytes.byteLength), "Cache-Control": "no-store" },
    });
  } catch (e) {
    const status = e instanceof FetchError ? e.status : 500;
    if (!(e instanceof FetchError)) console.error("[fetch-pdf]", e);
    return Response.json({ error: e instanceof FetchError ? e.message : "Couldn't download that PDF." }, { status });
  }
}
