import { getAccess } from "../../../../../lib/auth/session";
import { jsonError } from "../../../../../lib/http";
import { jobOf } from "../../../../../lib/plans/jobs";
import { loadMarker } from "../../../../../lib/plans/marker";
import { parseProjectId } from "../../../../../lib/project-id";
import { createServerSupabase } from "../../../../../lib/supabase/server";

/** Cómo va la lectura y si hay algo nuevo que mostrar. La pantalla pregunta cada pocos segundos. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { member } = await getAccess();
  if (!member) return jsonError(401, "NO_SESSION", "Su sesión venció. Vuelva a ingresar.");
  const id = parseProjectId((await context.params).id);
  const marker = id === null ? null : await loadMarker(await createServerSupabase(), id);
  if (id === null || marker === null) return jsonError(404, "NOT_FOUND", "Ese plano no existe.");
  const job = jobOf(id);
  return Response.json(
    {
      marker,
      job: job
        ? {
            messageId: job.intentId,
            step: job.step,
            seconds: Math.round((Date.now() - job.startedAt) / 1000),
            error: job.error,
          }
        : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
