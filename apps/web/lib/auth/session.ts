import "server-only";

import { redirect } from "next/navigation";

import { createServerSupabase } from "../supabase/server";
import type { Database } from "../database.types";

export type Role = Database["public"]["Enums"]["member_role"];

export type Member = {
  userId: string;
  email: string | undefined;
  orgId: string;
  role: Role;
  displayName: string | null;
};

/** Usuario y membresía del piloto (una organización). Null si no hay sesión o no hay membresía. */
export async function getCurrentMember(): Promise<Member | null> {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: membership } = await supabase
    .from("membership")
    .select("org_id, role, display_name")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();
  if (!membership) return null;

  return {
    userId: user.id,
    email: user.email,
    orgId: membership.org_id,
    role: membership.role,
    displayName: membership.display_name,
  };
}

/** Exige sesión; si no hay, redirige a ingresar. */
export async function requireMember(): Promise<Member> {
  const member = await getCurrentMember();
  if (!member) redirect("/ingresar");
  return member;
}

/** Exige uno de los roles dados; si no, redirige a proyectos. */
export async function requireRole(roles: readonly Role[]): Promise<Member> {
  const member = await requireMember();
  if (!roles.includes(member.role)) redirect("/proyectos");
  return member;
}

export const CAN_EDIT_PROJECTS: readonly Role[] = ["operator", "admin"];
// Subir fondo y calibrar exigen lo mismo que actualizar el proyecto (RLS project_update_operator).
// W09 permite a architect subir a `sources`, pero no actualizar `project`: ver PR, decisiones pendientes.
