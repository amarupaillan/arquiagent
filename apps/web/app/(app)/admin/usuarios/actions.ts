"use server";

import { z } from "zod";

import { requireRole } from "../../../../lib/auth/session";
import { INVITE_ROLES, inviteSchema, isSelfInvite } from "../../../../lib/projects/forms";
import { updatedExactlyOne } from "../../../../lib/projects/updates";
import { createAdminSupabase } from "../../../../lib/supabase/admin";
import { createServerSupabase } from "../../../../lib/supabase/server";
import { siteOrigin } from "../../../../lib/site";

export type UserActionResult = { error?: string; message?: string } | undefined;

const roleChangeSchema = z.object({
  userId: z.uuid(),
  role: z.enum(INVITE_ROLES),
});

/** Invita por correo y crea la membresía. Solo admin (se verifica antes de usar service_role). */
export async function inviteMember(
  _previous: UserActionResult,
  formData: FormData,
): Promise<UserActionResult> {
  const member = await requireRole(["admin"]);
  const parsed = inviteSchema.safeParse({
    email: String(formData.get("email") ?? "").trim(),
    role: formData.get("role") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Revise los datos." };
  }
  // service_role no pasa por membership_guard_own: el propio rol se bloquea aquí.
  if (isSelfInvite(parsed.data.email, member.email)) {
    return { error: "No puede invitarse ni cambiar su propio rol." };
  }

  const admin = createAdminSupabase();
  const origin = await siteOrigin();
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(
    parsed.data.email,
    { redirectTo: `${origin}/auth/callback?next=/restablecer` },
  );

  let userId = invited?.user?.id ?? null;
  if (!userId) {
    // Ya existía: buscarlo por correo para asignarle la membresía.
    const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    userId =
      list?.users.find((user) => user.email?.toLowerCase() === parsed.data.email.toLowerCase())
        ?.id ?? null;
    if (!userId) {
      return { error: inviteError?.message ?? "No pudimos invitar a ese correo." };
    }
  }
  if (userId === member.userId) {
    return { error: "No puede invitarse ni cambiar su propio rol." };
  }

  const { data, error } = await admin
    .from("membership")
    .upsert(
      {
        org_id: member.orgId,
        user_id: userId,
        role: parsed.data.role,
      },
      { onConflict: "org_id,user_id" },
    )
    .select("user_id");
  if (error || !updatedExactlyOne(data)) {
    return { error: "No pudimos crear la membresía." };
  }
  return { message: "Invitación enviada y rol asignado." };
}

/** Cambia el rol de otro miembro. RLS (solo admin) y disparador (no el propio rol) lo cumplen también. */
export async function changeMemberRole(
  _previous: UserActionResult,
  formData: FormData,
): Promise<UserActionResult> {
  const member = await requireRole(["admin"]);
  const parsed = roleChangeSchema.safeParse({
    userId: formData.get("userId") ?? "",
    role: formData.get("role") ?? "",
  });
  if (!parsed.success) {
    return { error: "Datos de rol no válidos." };
  }
  if (parsed.data.userId === member.userId) {
    return { error: "No puede cambiar su propio rol." };
  }

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("membership")
    .update({ role: parsed.data.role })
    .eq("org_id", member.orgId)
    .eq("user_id", parsed.data.userId)
    .select("user_id");
  if (error || !data || data.length === 0) {
    return { error: "No pudimos cambiar el rol." };
  }
  return { message: "Rol actualizado." };
}
