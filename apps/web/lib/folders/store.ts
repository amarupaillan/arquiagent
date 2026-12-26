import "server-only";

import { z } from "zod";

import type { Member } from "../auth/session";
import { PlanError } from "../plans/errors";
import type { Db } from "../plans/store";
import { updatedExactlyOne } from "../projects/updates";
import { isNotThere, refusal } from "./errors";
import type { Folder } from "./types";

// Los "Proyectos" de la pantalla (tabla `folder`): planos de un mismo local. Un plano que no está en
// ninguno es un plano suelto. La dirección se muestra en la ficha y nunca va en un pedido a la IA.

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

/** La ficha. Solo el nombre es obligatorio. */
export const Ficha = z.object({
  name: z.string().trim().min(1, "Póngale un nombre al proyecto.").max(200),
  about: optional(2000),
  location: optional(300),
});

const failed = (): PlanError =>
  new PlanError(503, "DB_UNAVAILABLE", "No pude hacerlo. Revise la conexión y pruebe de nuevo.");
const missingFolder = (): PlanError =>
  new PlanError(404, "NOT_FOUND", "Ya no encuentro ese proyecto. Vuelva a cargar la página.");
const missingPlan = (): PlanError =>
  new PlanError(404, "NOT_FOUND", "Ya no encuentro ese plano. Vuelva a cargar la página.");

function read(ficha: unknown): z.output<typeof Ficha> {
  const parsed = Ficha.safeParse(ficha);
  if (!parsed.success) {
    throw new PlanError(400, "BAD_INPUT", parsed.error.issues[0]?.message ?? "Revise los datos.");
  }
  return parsed.data;
}

/** null: la base todavía no tiene proyectos, y la app sigue solo con planos sueltos. */
export async function listFolders(
  db: Db,
  member: Member,
  { trashed = false } = {},
): Promise<Folder[] | null> {
  const found = db
    .from("folder")
    .select("id, name, about, location, created_at")
    .eq("org_id", member.orgId);
  const [folders, plans] = await Promise.all([
    (trashed ? found.not("trashed_at", "is", null) : found.is("trashed_at", null)).order(
      "created_at",
      { ascending: false },
    ),
    db
      .from("project")
      .select("id, folder_id")
      .eq("org_id", member.orgId)
      .is("trashed_at", null)
      .not("folder_id", "is", null),
  ]);
  const error = folders.error ?? plans.error;
  if (error) {
    if (isNotThere(error.code)) return null;
    throw failed();
  }
  return (folders.data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    about: row.about,
    location: row.location,
    kind: "kitchen",
    createdAt: row.created_at,
    planIds: (plans.data ?? []).filter((plan) => plan.folder_id === row.id).map((plan) => plan.id),
  }));
}

export async function createFolder(db: Db, member: Member, ficha: unknown): Promise<string> {
  const { data, error } = await db
    .from("folder")
    .insert({ org_id: member.orgId, ...read(ficha) })
    .select("id")
    .single();
  if (error) throw refusal(error);
  return data.id;
}

export async function saveFicha(
  db: Db,
  member: Member,
  folderId: string,
  ficha: unknown,
): Promise<void> {
  const { data, error } = await db
    .from("folder")
    .update(read(ficha))
    .eq("id", folderId)
    .eq("org_id", member.orgId)
    .select("id");
  if (error) throw refusal(error);
  if (!updatedExactlyOne(data)) throw missingFolder();
}

/** A la papelera o de vuelta: solo operador y dueño. Sus planos no se tocan y se ven sueltos. */
export async function trashFolder(
  db: Db,
  member: Member,
  folderId: string,
  trashed: boolean,
): Promise<void> {
  const { data, error } = await db
    .from("folder")
    .update({ trashed_at: trashed ? new Date().toISOString() : null })
    .eq("id", folderId)
    .eq("org_id", member.orgId)
    .select("id");
  if (error) throw refusal(error);
  if (!updatedExactlyOne(data)) throw missingFolder();
}

/** `folderId` null: el plano queda suelto. */
export async function movePlan(
  db: Db,
  member: Member,
  planId: string,
  folderId: string | null,
): Promise<void> {
  if (folderId !== null) {
    const found = await db
      .from("folder")
      .select("id")
      .eq("id", folderId)
      .eq("org_id", member.orgId)
      .is("trashed_at", null)
      .maybeSingle();
    if (found.error) throw refusal(found.error);
    if (!found.data) throw missingFolder();
  }
  const { data, error } = await db
    .from("project")
    .update({ folder_id: folderId })
    .eq("id", planId)
    .eq("org_id", member.orgId)
    .is("trashed_at", null)
    .select("id");
  if (error) throw refusal(error);
  if (!updatedExactlyOne(data)) throw missingPlan();
}
