import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Page auth gate + session refresh for Next.js 16 (proxy.ts, not middleware.ts).
 * Authentication only — role checks belong in pages / API routes / RLS.
 * /api/** is intentionally excluded; each API route must authenticate itself.
 *
 * Uses getClaims() (not getSession/getUser) so the access token is verified
 * against JWKS / Auth before we trust the user id. That also refreshes the
 * session cookie when the access token is near expiry.
 */
export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Do not intercalate other code between createServerClient and getClaims —
  // getClaims refreshes the session when needed.
  const { data } = await supabase.auth.getClaims();
  const userId = typeof data?.claims?.sub === "string" ? data.claims.sub : null;
  const { pathname } = request.nextUrl;

  function redirectToLogin() {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    for (const cookie of supabaseResponse.headers.getSetCookie()) {
      redirect.headers.append("Set-Cookie", cookie);
    }
    return redirect;
  }

  if (userId) {
    const { data: row, error } = await supabase
      .from("users")
      .select("disabled")
      .eq("auth_id", userId)
      .maybeSingle();
    if (!error && row?.disabled) {
      await supabase.auth.signOut();
      return redirectToLogin();
    }
  }

  if (!userId && pathname !== "/login") {
    return redirectToLogin();
  }

  if (userId && pathname === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|.*\\.(?:ico|jpeg|jpg|png|svg|gif|webp)$).*)",
  ],
};
