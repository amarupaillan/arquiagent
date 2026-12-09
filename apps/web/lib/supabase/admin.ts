import "server-only";

import { createClient } from "@supabase/supabase-js";

import { serviceSupabaseEnv } from "../env";
import type { AppDatabase } from "./database";

/**
 * Cliente con service_role: salta RLS. Solo para acciones de administración ya autorizadas
 * en el servidor (invitar usuarios, leer correos). Nunca llega al navegador.
 */
export function createAdminSupabase() {
  const { url, serviceRoleKey } = serviceSupabaseEnv();
  return createClient<AppDatabase>(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
