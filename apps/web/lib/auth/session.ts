import "server-only";

import { redirect } from "next/navigation";

import { createServerSupabase } from "../supabase/server";
import { accessRedirect } from "./access";
import type { Role } from "./roles";

// Las listas de roles por acción viven en roles.ts (sin "server-only", para poder probarlas).
export { CAN_EDIT_BACKGROUND, CAN_EDIT_PROJECTS, type Role } from "./roles";

export type Member = {
  userId: string;
  email: string | undefined;
  orgId: string;
  role: Role;
  displayName: string | null;
};

/** Sesión y membresía: distingue "sin sesión" de "con sesión pero sin organización". */
export async function getAccess(): Promise<{ hasUser: boolean; member: Member | null }> {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { hasUser: false, member: null };

  const { data: membership } = await supabase
    .from("membership")
    .select("org_id, role, display_name")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();
  if (!membership) return { hasUser: true, member: null };

  return {
    hasUser: true,
    member: {
      userId: user.id,
      email: user.email,
      orgId: membership.org_id,
      role: membership.role,
      displayName: membership.display_name,
    },
  };
}

/** Exige sesión y membresía: sin sesión, a ingresar; sin membresía, a /sin-acceso. */
export async function requireMember(): Promise<Member> {
  const { hasUser, member } = await getAccess();
  const target = accessRedirect({ hasUser, hasMembership: member !== null });
  if (target || !member) redirect(target ?? "/ingresar");
  return member;
}

/** Exige uno de los roles dados; si no, redirige a proyectos. */
export async function requireRole(roles: readonly Role[]): Promise<Member> {
  const member = await requireMember();
  if (!roles.includes(member.role)) redirect("/proyectos");
  return member;
}
