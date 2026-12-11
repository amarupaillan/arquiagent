"use server";

import { redirect } from "next/navigation";

import { safeNext } from "../../lib/safe-next";
import { createServerSupabase } from "../../lib/supabase/server";

export type AuthFormState = { error?: string; message?: string } | undefined;

export async function signIn(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = safeNext(String(formData.get("next") ?? ""));

  if (!email || !password) {
    return { error: "Ingrese correo y contraseña." };
  }

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    // Mismo mensaje para correo inexistente y contraseña mala: no revela qué cuentas existen.
    return { error: "Correo o contraseña incorrectos." };
  }

  redirect(next);
}
