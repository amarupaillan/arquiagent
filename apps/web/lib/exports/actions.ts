"use server";

import { requireMember } from "../auth/session";
import { createServerSupabase } from "../supabase/server";
import { handleExport, type ExportResponse } from "./handle-export";
import { tokenClient } from "./token-client";

/**
 * Encola una exportación con la sesión de W11, que vive en cookies (el botón de W15 la buscaba en
 * localStorage y no la encontraba). Mismas reglas que POST /api/projects/:projectId/exports:
 * handleExport valida la petición y verifica el token, y la RLS de `job` decide quién encola.
 */
export async function requestExport(
  projectId: string,
  revisionId: string,
  format: string,
): Promise<ExportResponse> {
  await requireMember();
  const supabase = await createServerSupabase();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return handleExport({
    projectId,
    authorization: session ? `Bearer ${session.access_token}` : null,
    body: { revisionId, format },
    makeDb: tokenClient,
  });
}
