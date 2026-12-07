/**
 * App-wide configuration. The product name is configurable through
 * NEXT_PUBLIC_APP_NAME so it can be renamed without touching code.
 */
export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "PaperPocket";
export const APP_TAGLINE = "Your personal research library";

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";

/**
 * Cloud sync (Supabase, with sign-in) is off unless NEXT_PUBLIC_CLOUD_SYNC=on.
 * Off = no account, no sign-in: the app opens straight into the library and
 * keeps everything on this device.
 */
export const CLOUD_ENABLED =
  process.env.NEXT_PUBLIC_CLOUD_SYNC?.trim() === "on" && Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const STORAGE_BUCKET = "papers";
export const MAX_PDF_BYTES = 80 * 1024 * 1024;
