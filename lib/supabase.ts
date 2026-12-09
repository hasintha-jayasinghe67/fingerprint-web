import { createBrowserClient } from "@supabase/ssr";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    "Missing Supabase env vars: NEXT_PUBLIC_SUPABASE_URL and " +
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set.\n" +
      "  - Local: add them to .env.local\n" +
      "  - Hosting: add them under project environment variables, then redeploy."
  );
}

/**
 * Browser client. Uses the publishable key (safe to expose); RLS still applies.
 * Prefer createBrowserClient over createClient so the session lives in cookies
 * that the Next.js proxy can refresh.
 */
export const supabase = createBrowserClient(supabaseUrl, supabasePublishableKey);
