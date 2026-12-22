"use server";

import { revalidatePath } from "next/cache";

import { CAN_DELETE_PROJECTS, CAN_TRASH, type Role } from "../../../lib/auth/roles";
import { type Member, requireMember } from "../../../lib/auth/session";
import { explain, planIdOrThrow } from "../../../lib/plans/api";
import type { Db } from "../../../lib/plans/store";
import { deleteForever, sendToTrash, takeFromTrash } from "../../../lib/plans/trash";
import { createServerSupabase } from "../../../lib/supabase/server";

/** Devuelve el problema en palabras simples, o null si quedó hecho. */
async function change(
  roles: readonly Role[],
  planId: string,
  how: (db: Db, member: Member, planId: string) => Promise<void>,
): Promise<string | null> {
  const member = await requireMember();
  if (!roles.includes(member.role)) return "Su cuenta no puede cambiar esto.";
  try {
    await how(await createServerSupabase(), member, planIdOrThrow(planId));
  } catch (error) {
    return explain(error).message;
  }
  // El menú también lista planos: cambia en todas las páginas.
  revalidatePath("/", "layout");
  return null;
}

export async function trashPlan(planId: string): Promise<string | null> {
  return change(CAN_TRASH, planId, sendToTrash);
}

export async function restorePlan(planId: string): Promise<string | null> {
  return change(CAN_TRASH, planId, takeFromTrash);
}

export async function deletePlan(planId: string): Promise<string | null> {
  return change(CAN_DELETE_PROJECTS, planId, deleteForever);
}
