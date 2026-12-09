import type { SupabaseClient } from "@supabase/supabase-js";

// Métodos de sesión que autorizan elegir una contraseña nueva sin la anterior: solo el enlace
// de recuperación o de invitación. Una sesión de contraseña normal no los trae.
const PASSWORD_SETUP_METHODS = ["recovery", "invite"] as const;

/** Verdadero si la sesión actual viene de un enlace de recuperación o de invitación (claim amr). */
export async function hasPasswordSetupSession(supabase: SupabaseClient): Promise<boolean> {
  const { data } = await supabase.auth.getClaims();
  const amr = (data?.claims?.amr ?? []) as Array<string | { method?: string }>;
  const methods = amr.map((entry) => (typeof entry === "string" ? entry : (entry.method ?? "")));
  return methods.some((method) => (PASSWORD_SETUP_METHODS as readonly string[]).includes(method));
}
