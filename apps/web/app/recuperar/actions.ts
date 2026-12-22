"use server";

import { siteOrigin } from "../../lib/site";
import { createServerSupabase } from "../../lib/supabase/server";
import type { AuthFormState } from "../../lib/auth/sign-in";

const GENERIC_MESSAGE =
  "Si el correo está registrado, le enviamos un enlace para cambiar la contraseña.";

export async function requestPasswordReset(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) {
    return { error: "Ingrese su correo." };
  }

  const supabase = await createServerSupabase();
  const origin = await siteOrigin();
  // Respuesta igual exista o no la cuenta: no se revela qué correos están registrados.
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?next=/restablecer`,
  });
  return { message: GENERIC_MESSAGE };
}
