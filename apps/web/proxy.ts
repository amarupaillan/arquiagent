import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { proxyRedirect } from "./lib/auth/access";
import { publicSupabaseEnv } from "./lib/env";
import type { AppDatabase } from "./lib/supabase/database";

/** Refresca la sesión de Supabase en cada navegación y redirige según haya o no sesión. */
export async function proxy(request: NextRequest) {
  const { url, anonKey } = publicSupabaseEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient<AppDatabase>(url, anonKey, {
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
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { pathname, search } = request.nextUrl;

  // Reglas en lib/auth/access.ts (rutas públicas, ingresar con next, /sin-acceso con sesión).
  const target = proxyRedirect({ hasUser: user !== null, pathname, search });
  if (target) {
    return NextResponse.redirect(new URL(target, request.url));
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|webp|svg|ico)$).*)"],
};
