import { z } from "zod";

import { CAN_DRAW } from "../../../../../lib/auth/roles";
import { getAccess } from "../../../../../lib/auth/session";
import { explain } from "../../../../../lib/plans/api";
import { docOrEmpty } from "../../../../../lib/plans/doc";
import { inTrash } from "../../../../../lib/plans/errors";
import { noticePage } from "../../../../../lib/plans/notice";
import {
  renderSheet,
  SHEET_TYPES,
  sheetFileName,
  sheetPayload,
} from "../../../../../lib/plans/sheet-file";
import { parseProjectId } from "../../../../../lib/project-id";
import { hasPlan } from "../../../../../lib/sketch/prompt";
import { createServerSupabase } from "../../../../../lib/supabase/server";

const Query = z.object({ version: z.uuid(), formato: z.enum(["pdf", "dxf"]) });

/** Una versión guardada, como lámina PDF o como DXF. No cambia nada: se puede recargar. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { member } = await getAccess();
  if (!member) return noticePage(401, "Su sesión venció. Vuelva a ingresar.");
  if (!CAN_DRAW.includes(member.role)) {
    return noticePage(403, "Su cuenta puede ver los planos, pero no bajarlos.");
  }
  const id = parseProjectId((await context.params).id);
  const query = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  const missing = (): Response => noticePage(404, "Ese plano no existe.");
  if (id === null || !query.success) return missing();

  const db = await createServerSupabase();
  const [org, project, revision] = await Promise.all([
    db.from("org").select("name").eq("id", member.orgId).maybeSingle(),
    db.from("project").select("name, trashed_at").eq("id", id).maybeSingle(),
    db
      .from("revision")
      .select("seq, doc, created_at")
      .eq("id", query.data.version)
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

  const format = query.data.formato;
  const { name } = project.data;
  const version = revision.data.seq;
  try {
    const file = await renderSheet(
      sheetPayload(format, {
        doc,
        company: org.data?.name ?? "",
        name,
        version,
        createdAt: new Date(revision.data.created_at),
      }),
    );
    const disposition = format === "pdf" ? "inline" : "attachment";
    return new Response(file, {
      headers: {
        "Content-Type": SHEET_TYPES[format],
        "Content-Length": String(file.byteLength),
        "Content-Disposition": `${disposition}; filename="${sheetFileName(name, version, format)}"`,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "desconocido";
    console.error(JSON.stringify({ event: "sheet_export_failed", format, reason }));
    return noticePage(500, "No pude hacer el archivo. Cierre esta página y vuelva a intentarlo.");
  }
}
