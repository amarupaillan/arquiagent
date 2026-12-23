"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { CAN_QUOTE } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";
import { explain, planIdOrThrow } from "../../../../../lib/plans/api";
import { readPesos } from "../../../../../lib/quote/money";
import { type LineChange, saveLine } from "../../../../../lib/quote/store";
import { createServerSupabase } from "../../../../../lib/supabase/server";

// Una acción de servidor recibe lo que mande el navegador: se revisa aunque TypeScript diga el tipo.
const Key = z.string().min(1).max(400);

/** Devuelve el problema en palabras simples, o null si quedó guardado. */
async function save(planId: string, key: string, change: LineChange): Promise<string | null> {
  const member = await requireMember();
  if (!CAN_QUOTE.includes(member.role)) return "Su cuenta no puede cambiar la cotización.";
  const line = Key.safeParse(key);
  if (!line.success) return "Esa línea no existe. Vuelva a cargar la página.";
  try {
    const id = planIdOrThrow(planId);
    await saveLine(await createServerSupabase(), member, id, line.data, change);
    revalidatePath(`/entregas/${id}`);
    return null;
  } catch (error) {
    return explain(error).message;
  }
}

/** Vacío: vuelve al precio de la librería, o queda sin precio. */
export async function savePrice(planId: string, key: string, text: string): Promise<string | null> {
  const price = readPesos(String(text).slice(0, 40));
  if (price === undefined) return "Escriba el precio en pesos, sin decimales: 1.250.000";
  return save(planId, key, { price });
}

export async function saveGroup(
  planId: string,
  key: string,
  group: "buy" | "make",
): Promise<string | null> {
  const parsed = z.enum(["buy", "make"]).safeParse(group);
  return parsed.success
    ? save(planId, key, { group: parsed.data })
    : "Esa línea no existe. Vuelva a cargar la página.";
}
