import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const supabasePublishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
/** Server-only secret — never prefix with NEXT_PUBLIC_ and never import client-side. */
export const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    "Missing Supabase env vars: NEXT_PUBLIC_SUPABASE_URL and " +
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set.\n" +
      "  - Local dev: add them to .env.local\n" +
      "  - Hosting: add them under project environment variables, then redeploy."
  );
}

/**
 * Server client that reads the user's session from the request cookies.
 * Used by route handlers for authenticated server-side work.
 */
export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  return createServerClient(supabaseUrl!, supabasePublishableKey!, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Called from a Server Component — can be ignored if proxy.ts is
          // refreshing sessions on every request.
        }
      },
    },
  });
}

/**
 * Secret-key client used ONLY by server-side admin routes. It bypasses RLS,
 * so callers must be verified as superusers before any operation is performed.
 * Throws if SUPABASE_SECRET_KEY is not configured.
 */
export function createSupabaseAdminClient() {
  if (!supabaseUrl || !supabaseSecretKey) {
    throw new Error(
      "Missing SUPABASE_SECRET_KEY env var (server-side only). " +
        "Add it to .env.local — never expose it to the browser."
    );
  }
  return createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
