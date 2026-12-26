import "server-only";

import { getAccess, type Member } from "../auth/session";
import { CAN_DRAW } from "../auth/roles";
import { jsonError } from "../http";
import { parseProjectId } from "../project-id";
import { createServerSupabase } from "../supabase/server";
import { UNEXPECTED } from "../unexpected";
import { type Db, PlanError } from "./store";

/**
 * Corre una ruta de planos con la sesión ya comprobada y los errores en palabras simples. `page`
 * reemplaza la respuesta JSON cuando el error lo va a leer una persona y no la app.
 */
export async function withDrawer(
  handler: (context: { db: Db; member: Member }) => Promise<Response>,
  page?: (status: number, message: string) => Response,
): Promise<Response> {
  const failed = (status: number, code: string, message: string): Response =>
    page ? page(status, message) : jsonError(status, code, message);
  const { hasUser, member } = await getAccess();
  if (!hasUser) return failed(401, "NO_SESSION", "Su sesión venció. Vuelva a ingresar.");
  if (!member || !CAN_DRAW.includes(member.role)) {
    return failed(403, "FORBIDDEN", "Su cuenta puede ver los planos, pero no cambiarlos.");
  }
  try {
    return await handler({ db: await createServerSupabase(), member });
  } catch (error) {
    const { status, code, message } = explain(error);
    return failed(status, code, message);
  }
}

/** Cualquier error, con su código HTTP y en palabras simples. */
export function explain(error: unknown): { status: number; code: string; message: string } {
  if (error instanceof PlanError) return error;
  const name = error instanceof Error ? error.name : "desconocido";
  console.error(JSON.stringify({ event: "plan_route_failed", name }));
  return { status: 500, code: "UNEXPECTED", message: UNEXPECTED };
}

export function planIdOrThrow(raw: string): string {
  const id = parseProjectId(raw);
  if (id === null) throw new PlanError(404, "NOT_FOUND", "Ese plano no existe.");
  return id;
}

/** Redirección relativa: en el iPad la dirección no es la que cree tener el servidor. */
export const seeOther = (location: string): Response =>
  new Response(null, { status: 303, headers: { Location: location } });
