"use server";

import { redirect } from "next/navigation";

import { CAN_DRAW } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
import { explain } from "../../../../lib/plans/api";
import { parseProjectId } from "../../../../lib/project-id";
import { createServerSupabase } from "../../../../lib/supabase/server";
import { bringSurvey } from "../../../../lib/surveys/store";

/** Hace un plano con lo medido y lo abre. Solo vuelve si algo falló, con el motivo. */
export async function bring(surveyId: string, versionId: string): Promise<string> {
  const member = await requireMember();
  if (!CAN_DRAW.includes(member.role)) return "Su cuenta no puede crear planos.";
  // Llegan del navegador: pueden no ser ni texto.
  const [survey, version] = [parseProjectId(String(surveyId)), parseProjectId(String(versionId))];
  if (survey === null || version === null) return "Esa pieza no existe.";
  let planId: string;
  try {
    planId = await bringSurvey(await createServerSupabase(), member, survey, version);
  } catch (error) {
    return explain(error).message;
  }
  redirect(`/planos/${planId}`);
}
