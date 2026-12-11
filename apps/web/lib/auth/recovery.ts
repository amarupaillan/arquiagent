import type { SupabaseClient } from "@supabase/supabase-js";

// Métodos de sesión que prueban control del correo y por eso autorizan elegir una contraseña nueva
// sin la anterior. Supabase registra "otp" al verificar el token_hash de una invitación o de una
// recuperación (/auth/callback) y "recovery" o "invite" en otros flujos. Una sesión iniciada con
// contraseña ("password") no sirve.
const PASSWORD_SETUP_METHODS: readonly string[] = ["otp", "recovery", "invite"];

/** El enlace se usa al tiro: pasado este plazo desde que se abrió, hay que pedir otro. */
export const PASSWORD_SETUP_WINDOW_SECONDS = 30 * 60;

// Tolerancia por relojes desfasados entre Supabase Auth y el servidor de la app.
const CLOCK_SKEW_SECONDS = 60;

/** Verdadero si el claim amr trae un método que prueba control del correo, usado hace poco. */
export function canSetPasswordFromAmr(amr: unknown, nowSeconds: number): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (typeof method !== "string" || !PASSWORD_SETUP_METHODS.includes(method)) return false;
    if (typeof timestamp !== "number") return false;
    const age = nowSeconds - timestamp;
    return age >= -CLOCK_SKEW_SECONDS && age <= PASSWORD_SETUP_WINDOW_SECONDS;
  });
}

/** Verdadero si la sesión actual viene de un enlace de invitación o de recuperación reciente. */
export async function hasPasswordSetupSession(
  supabase: SupabaseClient,
  now: number = Date.now(),
): Promise<boolean> {
  const { data } = await supabase.auth.getClaims();
  return canSetPasswordFromAmr(data?.claims?.amr, Math.floor(now / 1000));
}
