import "server-only";

import { z } from "zod";

import { CAN_TRASH } from "../auth/roles";
import { getAccess, type Member } from "../auth/session";
import { jsonError } from "../http";
import { explain } from "../plans/api";
import { PlanError } from "../plans/errors";
import type { Db } from "../plans/store";
import { createServerSupabase } from "../supabase/server";

/**
 * Como `withDrawer`, pero con los roles de los proyectos: arquitecto, operador y dueño. `read` deja
 * pasar a cualquiera de la organización. Lo demás lo decide la base.
 */
export async function withFolders(
  handler: (context: { db: Db; member: Member }) => Promise<Response>,
  { read = false } = {},
): Promise<Response> {
  const { hasUser, member } = await getAccess();
  if (!hasUser) return jsonError(401, "NO_SESSION", "Su sesión venció. Vuelva a ingresar.");
  if (!member || (!read && !CAN_TRASH.includes(member.role))) {
    return jsonError(403, "FORBIDDEN", "Su cuenta puede ver los proyectos, pero no cambiarlos.");
  }
  try {
    return await handler({ db: await createServerSupabase(), member });
  } catch (error) {
    const { status, code, message } = explain(error);
    return jsonError(status, code, message);
  }
}

export function idOrThrow(raw: unknown, message = "Ese proyecto no existe."): string {
  const parsed = z.uuid().safeParse(raw);
  if (!parsed.success) throw new PlanError(404, "NOT_FOUND", message);
  return parsed.data;
}

/** El proyecto donde nace un plano. Sin dato: plano suelto. */
export function folderOf(form: FormData): string | null {
  const raw = form.get("folder");
  return raw === null || raw === "" ? null : idOrThrow(raw);
}

export async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) {
    throw new PlanError(400, "BAD_INPUT", "No entendí los datos.");
  }
  return body as Record<string, unknown>;
}
