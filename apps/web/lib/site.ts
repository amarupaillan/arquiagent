import "server-only";

import { headers } from "next/headers";

/**
 * Origen de la app para enlaces de correo. Supabase solo acepta redirecciones de su lista
 * (additional_redirect_urls en supabase/config.toml); cualquier otro host cae al Site URL.
 */
export async function siteOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const local = host.startsWith("localhost") || host.startsWith("127.0.0.1");
  const proto = h.get("x-forwarded-proto") ?? (local ? "http" : "https");
  return `${proto}://${host}`;
}
