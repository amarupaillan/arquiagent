import type { SupabaseClient } from "@supabase/supabase-js";

import { exportIdemKey, isUuid, parseExportRequest } from "./export-request";

export interface ExportResponse {
  status: number;
  body: Record<string, unknown>;
}

export interface HandleExportInput {
  projectId: string;
  authorization: string | null;
  body: unknown;
  /** Cliente con el JWT del operador en la cabecera: RLS decide qué puede ver y encolar. */
  makeDb: (accessToken: string) => SupabaseClient;
}

const JOB_TYPE = "cad.export";

/**
 * POST /api/projects/:projectId/exports. Nunca usa la clave de servicio: la política
 * `job_insert_operator` (W09) permite encolar solo a operadores y administradores.
 */
export async function handleExport(input: HandleExportInput): Promise<ExportResponse> {
  if (!isUuid(input.projectId)) return { status: 404, body: { error: "proyecto no encontrado" } };
  const token = input.authorization?.match(/^Bearer\s+(\S+)$/)?.[1];
  if (token === undefined) return { status: 401, body: { error: "inicia sesión para exportar" } };

  const parsed = parseExportRequest(input.body);
  if (!parsed.ok) return { status: parsed.status, body: { error: parsed.error } };

  const db = input.makeDb(token);
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError !== null || auth.user === null) {
    return { status: 401, body: { error: "sesión vencida" } };
  }

  const project = await db
    .from("project")
    .select("org_id, trashed_at")
    .eq("id", input.projectId)
    .maybeSingle();
  if (project.error !== null)
    return { status: 500, body: { error: "no se pudo leer el proyecto" } };
  if (project.data === null) return { status: 404, body: { error: "proyecto no encontrado" } };
  if (project.data.trashed_at) {
    return { status: 409, body: { error: "el proyecto está en la papelera" } };
  }

  const revision = await db
    .from("revision")
    .select("id")
    .eq("id", parsed.value.revisionId)
    .eq("project_id", input.projectId)
    .maybeSingle();
  if (revision.error !== null)
    return { status: 500, body: { error: "no se pudo leer la revisión" } };
  if (revision.data === null) return { status: 404, body: { error: "revisión no encontrada" } };

  const inserted = await db
    .from("job")
    .insert({
      org_id: project.data.org_id,
      project_id: input.projectId,
      type: JOB_TYPE,
      payload: { revision_id: parsed.value.revisionId, format: parsed.value.format },
      idem_key: exportIdemKey(parsed.value),
    })
    .select("id");
  if (inserted.error !== null) {
    if (inserted.error.code === "23505") {
      return {
        status: 409,
        body: { error: "esta revisión ya tiene esa exportación en cola o terminada" },
      };
    }
    if (inserted.error.code === "42501") {
      return { status: 403, body: { error: "solo operadores pueden exportar" } };
    }
    return { status: 500, body: { error: "no se pudo encolar la exportación" } };
  }
  return { status: 202, body: { status: "queued", format: parsed.value.format } };
}
