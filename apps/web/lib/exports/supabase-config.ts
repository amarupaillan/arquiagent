import { demoMode } from "../demo/flag";

/** Configuración pública de Supabase (anon key). La clave de servicio no entra en la web. */
export function supabaseConfig(): { url: string; anonKey: string } {
  if (demoMode()) throw new Error("La demostración no usa la base alojada.");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  if (url === "" || anonKey === "") {
    throw new Error(
      "faltan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY (ver .env.example)",
    );
  }
  return { url, anonKey };
}
