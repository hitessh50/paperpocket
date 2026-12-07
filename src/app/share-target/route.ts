/**
 * Fallback for Android's share sheet when the service worker isn't active yet.
 * (Normally public/sw.js intercepts this POST so shared PDF files are kept.)
 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const q = new URLSearchParams();
  for (const key of ["url", "text", "title"]) {
    const v = form?.get(key);
    if (typeof v === "string" && v.trim()) q.set(`share_${key}`, v.trim().slice(0, 2000));
  }
  const file = form?.get("pdf");
  if (file && typeof file !== "string") q.set("share_error", "file");
  return Response.redirect(new URL(`/add?${q.toString()}`, req.url), 303);
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = new URLSearchParams();
  for (const key of ["url", "text", "title"]) {
    const v = url.searchParams.get(key);
    if (v) q.set(`share_${key}`, v);
  }
  return Response.redirect(new URL(`/add?${q.toString()}`, req.url), 303);
}
