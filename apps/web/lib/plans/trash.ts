import "server-only";

import type { Member } from "../auth/session";
import { isOrdering } from "../understand/alone";
import { updatedExactlyOne } from "../projects/updates";
import { PlanError } from "./errors";
import { isWorking, jobOf, oneAtATime } from "./jobs";
import { hasBackground } from "./list";
import type { Db } from "./store";

// Papelera de planos (D57). La fecha y la persona las pone la base. Lo que no se puede tocar vuelve
// con cero filas y sin error: por eso siempre se cuenta la fila.
const missing = (): PlanError =>
  new PlanError(404, "NOT_FOUND", "Ya no encuentro ese plano. Vuelva a cargar la página.");
const failed = (): PlanError =>
  new PlanError(503, "DB_UNAVAILABLE", "No pude hacerlo. Revise la conexión y pruebe de nuevo.");
const forbidden = (): PlanError =>
  new PlanError(403, "FORBIDDEN", "Su cuenta no puede cambiar esto.");
const keepsVersions = (): PlanError =>
  new PlanError(
    409,
    "HAS_VERSIONS",
    "Ese plano tiene cosas guardadas y no se puede borrar para siempre. Sigue en la papelera.",
  );

/** Lo saca de las listas. No se borra nada. */
export function sendToTrash(db: Db, member: Member, planId: string): Promise<void> {
  return oneAtATime(planId, async () => {
    // Una lectura a medias dejaría su propuesta en un plano que ya nadie ve.
    if (isWorking(jobOf(planId)) || isOrdering(planId)) {
      throw new PlanError(409, "BUSY", "Todavía estoy leyendo ese plano. Espere a que termine.");
    }
    await mark(db, member, planId, new Date().toISOString());
  });
}

export function takeFromTrash(db: Db, member: Member, planId: string): Promise<void> {
  return oneAtATime(planId, () => mark(db, member, planId, null));
}

async function mark(db: Db, member: Member, planId: string, at: string | null): Promise<void> {
  const { data, error } = await db
    .from("project")
    .update({ trashed_at: at })
    .eq("id", planId)
    .eq("org_id", member.orgId)
    .select("id");
  if (error) throw error.code === "42501" ? forbidden() : failed();
  if (!updatedExactlyOne(data)) throw missing();
}

/**
 * Borra para siempre algo que está en la papelera y no tiene nada guardado. Con versiones lo rechaza
 * la base (`revision_forbid_delete`); con un fondo, la app, porque el archivo quedaría suelto.
 */
export function deleteForever(db: Db, member: Member, planId: string): Promise<void> {
  return oneAtATime(planId, async () => {
    const found = await db
      .from("project")
      .select("settings")
      .eq("id", planId)
      .eq("org_id", member.orgId)
      .maybeSingle();
    if (found.error) throw failed();
    if (!found.data) throw missing();
    if (hasBackground(found.data.settings)) throw keepsVersions();
    const { data, error } = await db
      .from("project")
      .delete()
      .eq("id", planId)
      .eq("org_id", member.orgId)
      // Si alguien lo recuperó recién, ya no se borra.
      .not("trashed_at", "is", null)
      .select("id");
    if (error) throw error.code === "42501" ? keepsVersions() : failed();
    if (!updatedExactlyOne(data)) throw missing();
  });
}
