import "server-only";

import type { AuthPort } from "../auth";
import { createServerSupabase } from "../supabase/server";
import { CAN_DRAW } from "./roles";
import { getAccess } from "./session";

/** Quien puede dibujar, y solo sobre un plano de su organización (la base lo filtra con RLS). */
export const planPort: AuthPort = {
  async authorize(_request, projectId) {
    const { hasUser, member } = await getAccess();
    if (!hasUser) return { ok: false, reason: "unauthenticated" };
    if (!member || !CAN_DRAW.includes(member.role)) return { ok: false, reason: "forbidden" };
    const db = await createServerSupabase();
    const { data, error } = await db
      .from("project")
      .select("id")
      .eq("id", projectId)
      .eq("org_id", member.orgId)
      // Sobre un plano en la papelera no se gasta.
      .is("trashed_at", null)
      .maybeSingle();
    // `gate` convierte esto en 503: sin respuesta de la base no se sabe si el plano es suyo.
    if (error) throw new Error("project_unavailable");
    if (!data) return { ok: false, reason: "forbidden" };
    return { ok: true, scope: { orgId: member.orgId, userId: member.userId } };
  },
};
