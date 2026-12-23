import { z } from "zod";

import { CAN_QUOTE } from "../../../../../lib/auth/roles";
import { getAccess } from "../../../../../lib/auth/session";
import { explain, planIdOrThrow } from "../../../../../lib/plans/api";
import { noticePage } from "../../../../../lib/plans/notice";
import { chileanDate, renderSheet, sheetFileName } from "../../../../../lib/plans/sheet-file";
import { QUOTE_TYPES } from "../../../../../lib/quote/file";
import { quotePayload } from "../../../../../lib/quote/pdf";
import { loadQuote } from "../../../../../lib/quote/store";
import { type QuoteFile, quoteWorkbook } from "../../../../../lib/quote/xlsx";
import { createServerSupabase } from "../../../../../lib/supabase/server";

const Query = z.object({
  version: z.uuid(),
  contra: z.uuid().optional(),
  formato: z.enum(["pdf", "xlsx"]),
});

/** La cotización de una versión guardada, con los precios de este momento. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { member } = await getAccess();
  if (!member) return noticePage(401, "Su sesión venció. Vuelva a ingresar.");
  if (!CAN_QUOTE.includes(member.role)) {
    return noticePage(403, "Su cuenta puede ver la cotización, pero no bajarla.");
  }
  const query = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return noticePage(404, "Esa cotización no existe.");
  const { formato, version, contra } = query.data;
  let file: QuoteFile;
  try {
    const db = await createServerSupabase();
    const view = await loadQuote(db, member, planIdOrThrow((await context.params).id), {
      version,
      against: contra,
    });
    const org = await db.from("org").select("name").eq("id", member.orgId).maybeSingle();
    file = {
      company: org.data?.name ?? "",
      name: view.name,
      version: view.version.seq,
      // La de hoy, no la de la versión: los precios son de hoy.
      date: chileanDate(new Date()),
      quote: view.quote,
      changes: view.changes,
      against: view.against?.seq ?? null,
    };
  } catch (error) {
    const { status, message } = explain(error);
    return noticePage(status, message);
  }
  try {
    const bytes =
      formato === "xlsx"
        ? quoteWorkbook(file)
        : await renderSheet(quotePayload(file), process.env, "quote_sheet");
    const disposition = formato === "pdf" ? "inline" : "attachment";
    const name = `cotizacion-${sheetFileName(file.name, file.version, formato)}`;
    return new Response(bytes, {
      headers: {
        "Content-Type": QUOTE_TYPES[formato],
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `${disposition}; filename="${name}"`,
        // Un precio puede cambiar en cualquier momento: el archivo no se guarda.
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "desconocido";
    console.error(JSON.stringify({ event: "quote_export_failed", format: formato, reason }));
    return noticePage(500, "No pude hacer el archivo. Cierre esta página y vuelva a intentarlo.");
  }
}
