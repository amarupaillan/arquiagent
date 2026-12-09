import { createBrowserClient } from "@supabase/ssr";

import { publicSupabaseEnv } from "../env";
import type { AppDatabase } from "./database";

/** Cliente del navegador (sesión en cookies). Se crea al llamarlo, no al importar. */
export function createBrowserSupabase() {
  const { url, anonKey } = publicSupabaseEnv();
  return createBrowserClient<AppDatabase>(url, anonKey);
}
