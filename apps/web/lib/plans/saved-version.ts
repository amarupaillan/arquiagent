import "server-only";

import { CAN_DRAW } from "../auth/roles";
import { getAccess } from "../auth/session";
import { parseProjectId } from "../project-id";
import { hasPlan } from "../sketch/prompt";
import { createServerSupabase } from "../supabase/server";
import { explain } from "./api";
import { docOrEmpty } from "./doc";
import { inTrash } from "./errors";
import { noticePage } from "./notice";
import type { SheetData } from "./sheet-file";

/**
 * Lo que va en un archivo: una versión guardada de un plano que esta persona puede bajar. Si no puede, o
 * no hay, la página que lo explica. El plano ajeno no se distingue del que no existe (RLS).
 */
export async function savedVersion(
  planId: string,
  versionId: string | undefined,
): Promise<SheetData | Response> {
  const { member } = await getAccess();
  if (!member) return noticePage(401, "Su sesión venció. Vuelva a ingresar.");
  if (!CAN_DRAW.includes(member.role)) {
    return noticePage(403, "Su cuenta puede ver los planos, pero no bajarlos.");
  }
  const id = parseProjectId(planId);
  const missing = (): Response => noticePage(404, "Ese plano no existe.");
  if (id === null || versionId === undefined) return missing();

  const db = await createServerSupabase();
  const [org, project, revision] = await Promise.all([
    db.from("org").select("name").eq("id", member.orgId).maybeSingle(),
    db.from("project").select("name, trashed_at").eq("id", id).maybeSingle(),
    db
      .from("revision")
      .select("seq, doc, created_at")
      .eq("id", versionId)
      .eq("project_id", id)
      .eq("kind", "plan")
      .maybeSingle(),
  ]);
  if (!project.data || !revision.data) return missing();
  if (project.data.trashed_at) {
    const { status, message } = inTrash();
    return noticePage(status, message);
  }
  let doc;
  try {
    doc = docOrEmpty(revision.data.doc);
  } catch (error) {
    const { status, message } = explain(error);
    return noticePage(status, message);
  }
  if (!hasPlan(doc)) return noticePage(409, "Todavía no hay un plano para exportar.");
  return {
    doc,
    company: org.data?.name ?? "",
    name: project.data.name,
    version: revision.data.seq,
    createdAt: new Date(revision.data.created_at),
  };
}
