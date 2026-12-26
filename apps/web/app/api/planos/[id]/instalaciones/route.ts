import { z } from "zod";

import { CAN_QUOTE } from "../../../../../lib/auth/roles";
import { getAccess } from "../../../../../lib/auth/session";
import { explain, planIdOrThrow } from "../../../../../lib/plans/api";
import { noticePage } from "../../../../../lib/plans/notice";
import { chileanDate, renderSheet, sheetFileName } from "../../../../../lib/plans/sheet-file";
import { QUOTE_TYPES } from "../../../../../lib/quote/file";
import {
  type ServicesFile,
  servicesPayload,
  servicesWorkbook,
} from "../../../../../lib/services/export";
import { loadServices } from "../../../../../lib/services/store";
import { createServerSupabase } from "../../../../../lib/supabase/server";

const Query = z.object({ version: z.uuid(), formato: z.enum(["pdf", "xlsx"]) });

/** El cuadro de instalaciones de una versión guardada, con las fichas de este momento. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { member } = await getAccess();
  if (!member) return noticePage(401, "Su sesión venció. Vuelva a ingresar.");
  if (!CAN_QUOTE.includes(member.role)) {
    return noticePage(403, "Su cuenta puede ver el cuadro, pero no bajarlo.");
  }
  const query = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return noticePage(404, "Ese cuadro no existe.");
  const { formato, version } = query.data;
  let file: ServicesFile;
  try {
    const db = await createServerSupabase();
    const planId = planIdOrThrow((await context.params).id);
    const view = await loadServices(db, member, planId, version);
    const org = await db.from("org").select("name").eq("id", member.orgId).maybeSingle();
    file = {
      company: org.data?.name ?? "",
      name: view.name,
      version: view.version.seq,
      // La de hoy, no la de la versión: las fichas son las de hoy.
      date: chileanDate(new Date()),
      table: view.table,
    };
  } catch (error) {
    const { status, message } = explain(error);
    return noticePage(status, message);
  }
  try {
    const bytes =
      formato === "xlsx"
        ? servicesWorkbook(file)
        : await renderSheet(servicesPayload(file), process.env, "services_sheet");
    const disposition = formato === "pdf" ? "inline" : "attachment";
    const name = `instalaciones-${sheetFileName(file.name, file.version, formato)}`;
    return new Response(bytes, {
      headers: {
        "Content-Type": QUOTE_TYPES[formato],
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `${disposition}; filename="${name}"`,
        // Una ficha puede cambiar en cualquier momento: el archivo no se guarda.
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "desconocido";
    console.error(JSON.stringify({ event: "services_export_failed", format: formato, reason }));
    return noticePage(500, "No pude hacer el archivo. Cierre esta página y vuelva a intentarlo.");
  }
}
