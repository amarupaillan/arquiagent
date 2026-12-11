// Variables públicas y privadas de Supabase. Se leen al usarlas, no al importar el módulo,
// para que `next build` no falle si faltan. Nunca imprimir los valores.

export function publicSupabaseEnv(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY (ver .env.example).",
    );
  }
  return { url, anonKey };
}

export function serviceSupabaseEnv(): { url: string; serviceRoleKey: string } {
  const { url } = publicSupabaseEnv();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY (ver .env.example). Solo para el servidor.");
  }
  return { url, serviceRoleKey };
}
