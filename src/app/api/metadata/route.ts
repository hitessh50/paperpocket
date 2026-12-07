import { FetchError } from "@/lib/metadata/server/net";
import { resolveInput } from "@/lib/metadata/server/resolve";
import { requireUser } from "../_auth";

export async function POST(req: Request) {
  const denied = await requireUser(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => ({}))) as { input?: string };
  if (!body.input || body.input.length > 2000) {
    return Response.json({ error: "Paste a DOI, arXiv link, paper page or PDF link." }, { status: 400 });
  }
  try {
    return Response.json(await resolveInput(body.input));
  } catch (e) {
    const status = e instanceof FetchError ? e.status : 500;
    const message = e instanceof FetchError ? e.message : "Something went wrong while looking up that paper.";
    if (!(e instanceof FetchError)) console.error("[metadata]", e);
    return Response.json({ error: message }, { status });
  }
}
