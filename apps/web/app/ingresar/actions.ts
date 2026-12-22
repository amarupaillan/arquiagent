"use server";

import { redirect } from "next/navigation";

import { type AuthFormState, isConnectionFailure, NO_CONNECTION } from "../../lib/auth/sign-in";
import { safeNext } from "../../lib/safe-next";
import { createServerSupabase } from "../../lib/supabase/server";

export async function signIn(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = safeNext(String(formData.get("next") ?? ""));

  if (!email || !password) {
    return { error: "Ingrese correo y contraseña." };
  }

  const supabase = await createServerSupabase();
  let error;
  try {
    ({ error } = await supabase.auth.signInWithPassword({ email, password }));
  } catch {
    return { error: NO_CONNECTION };
  }
  if (error) {
    if (isConnectionFailure(error)) return { error: NO_CONNECTION };
    // Mismo mensaje para correo inexistente y contraseña mala: no revela qué cuentas existen.
    return { error: "Correo o contraseña incorrectos." };
  }

  redirect(next);
}
