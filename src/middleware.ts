import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isAuthRoute = request.nextUrl.pathname.startsWith("/login") ||
    request.nextUrl.pathname.startsWith("/reset-password") ||
    request.nextUrl.pathname.startsWith("/forgot-password") ||
    request.nextUrl.pathname.startsWith("/auth/confirm") ||
    request.nextUrl.pathname.startsWith("/mantenimiento") ||
    request.nextUrl.pathname.startsWith("/encuesta") ||
    request.nextUrl.pathname.startsWith("/plan-de-pagos") ||
    // Public check behind the Aprendizaje certificate's QR.
    request.nextUrl.pathname.startsWith("/certificados/") ||
    request.nextUrl.pathname.startsWith("/api/attendance") ||
    // The door-access agent on the N3000 server; each route checks `Bearer $ACCESS_AGENT_SECRET`.
    request.nextUrl.pathname.startsWith("/api/control-acceso/agente/") ||
    // The same agent reads the printers' toner levels; same bearer check.
    request.nextUrl.pathname.startsWith("/api/inventario-ti/agente/") ||
    // Vercel crons carry no session; each route checks `Bearer $CRON_SECRET`.
    request.nextUrl.pathname.startsWith("/api/cron/");

  if (!user && !isAuthRoute) {
    const loginUrl = new URL("/login", request.url);
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|icon.svg|icon|apple-icon|sw.js).*)",
  ],
};
