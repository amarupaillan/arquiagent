import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { supabaseConfig } from "./supabase-config";

/** Cliente con el JWT del usuario en la cabecera: RLS decide. Nunca usa la clave de servicio. */
export function tokenClient(accessToken: string): SupabaseClient {
  const { url, anonKey } = supabaseConfig();
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
