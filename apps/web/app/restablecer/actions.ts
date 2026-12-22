"use server";

import { redirect } from "next/navigation";

import { HOME_PATH } from "../../lib/auth/access";
import { hasPasswordSetupSession } from "../../lib/auth/recovery";
import { passwordSchema } from "../../lib/projects/forms";
import { createServerSupabase } from "../../lib/supabase/server";
import type { AuthFormState } from "../../lib/auth/sign-in";

export async function setNewPassword(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const password = String(formData.get("password") ?? "");
  const confirmation = String(formData.get("confirmation") ?? "");

  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Contraseña no válida." };
  }
  if (password !== confirmation) {
    return { error: "Las contraseñas no coinciden." };
  }

  const supabase = await createServerSupabase();
  if (!(await hasPasswordSetupSession(supabase))) {
    return { error: "El enlace ya no es válido. Pida uno nuevo." };
  }
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return { error: "No pudimos cambiar la contraseña. Pida un enlace nuevo." };
  }

  redirect(HOME_PATH);
}
