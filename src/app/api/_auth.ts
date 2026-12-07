import "server-only";
import { createClient } from "@supabase/supabase-js";
import { CLOUD_ENABLED, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/config";

/**
 * In cloud mode, API routes only serve signed-in users so the server can't be
 * used as an open proxy. In on-device mode there are no accounts.
 */
export async function requireUser(req: Request): Promise<Response | null> {
  if (!CLOUD_ENABLED) return null;
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return Response.json({ error: "Please sign in." }, { status: 401 });
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) return Response.json({ error: "Your session has expired. Please sign in again." }, { status: 401 });
  return null;
}
