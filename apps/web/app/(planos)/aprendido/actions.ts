"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { CAN_DRAW } from "../../../lib/auth/roles";
import { requireMember } from "../../../lib/auth/session";
import { updatedExactlyOne } from "../../../lib/projects/updates";
import { createServerSupabase } from "../../../lib/supabase/server";

const NoteText = z.string().trim().min(1).max(240);
const NOT_ALLOWED = "Su cuenta no puede cambiar esto.";
const FAILED = "No pude guardar. Vuelva a intentarlo.";

/** Guarda algo que el arquitecto enseñó. Devuelve el problema, o null si quedó guardado. */
export async function remember(text: string): Promise<string | null> {
  const member = await requireMember();
  if (!CAN_DRAW.includes(member.role)) return NOT_ALLOWED;
  const parsed = NoteText.safeParse(text);
  if (!parsed.success) return "Escriba una frase corta (hasta 240 letras).";
  const db = await createServerSupabase();
  const { error } = await db
    .from("learned_note")
    .insert({ org_id: member.orgId, text: parsed.data, created_by: member.userId });
  if (error) return FAILED;
  revalidatePath("/aprendido");
  return null;
}

export async function forget(id: string): Promise<string | null> {
  const member = await requireMember();
  if (!CAN_DRAW.includes(member.role)) return NOT_ALLOWED;
  if (!z.uuid().safeParse(id).success) return FAILED;
  const db = await createServerSupabase();
  const { data, error } = await db.from("learned_note").delete().eq("id", id).select("id");
  if (error || !updatedExactlyOne(data)) return "No pude borrarlo. Vuelva a intentarlo.";
  revalidatePath("/aprendido");
  return null;
}
