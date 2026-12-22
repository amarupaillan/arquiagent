import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { demoMode } from "../demo/flag";
import { publicSupabaseEnv } from "../env";
import type { AppDatabase } from "./database";

/** Cliente del servidor con la sesión del usuario (RLS aplica). */
export async function createServerSupabase() {
  if (demoMode() && process.env.NODE_ENV !== "production") {
    const { demoClient } = await import("../demo/client");
    return demoClient();
  }
  const { url, anonKey } = publicSupabaseEnv();
  const cookieStore = await cookies();
  return createServerClient<AppDatabase>(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Los componentes de servidor no pueden escribir cookies; el proxy refresca la sesión.
        }
      },
    },
  });
}
