/**
 * Supabase project URL and publishable key. Tolerates a URL pasted from the API page
 * with "/rest/v1/" or a trailing slash on the end.
 */
export const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")
  .trim()
  .replace(/\/(rest|auth|storage)\/v1\/?$/, "")
  .replace(/\/+$/, "");
export const SUPABASE_KEY = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "").trim();
