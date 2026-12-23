import type { PlanDoc } from "@arquiagent/plan-contract";
import { z } from "zod";

import { DrawingQuery, pagesFor } from "../../../../../lib/plans/drawing-pages";
import { noticePage } from "../../../../../lib/plans/notice";
import { savedVersion } from "../../../../../lib/plans/saved-version";
import {
  renderSheet,
  sheetFileName,
  sheetResponse,
  viewsPayload,
} from "../../../../../lib/plans/sheet-file";

const Query = DrawingQuery.extend({ version: z.uuid(), formato: z.enum(["pdf", "dxf"]) });

const NAMES = { elevaciones: "elevaciones", corte: "corte", fabricacion: "fabricacion" } as const;

/** Elevaciones, un corte o planos de fabricación de una versión guardada. No cambia nada. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const query = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  const data = await savedVersion((await context.params).id, query.data?.version);
  if (data instanceof Response) return data;
  if (!query.success) return noticePage(404, "Esa lámina no existe.");
  const { formato, tipo } = query.data;
  try {
    const pages = pagesFor(data.doc as PlanDoc, query.data);
    if (pages.length === 0) {
      return noticePage(409, "No hay ninguna lámina que dibujar. Vuelva al plano y revíselo.");
    }
    const file = await renderSheet(viewsPayload(formato, data, pages), process.env, "views_sheet");
    const about = query.data.cual === undefined ? NAMES[tipo] : (pages[0]?.name ?? NAMES[tipo]);
    return sheetResponse(
      file,
      formato,
      sheetFileName(`${data.name} ${about}`, data.version, formato),
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : "desconocido";
    console.error(JSON.stringify({ event: "drawing_export_failed", formato, tipo, reason }));
    return noticePage(500, "No pude hacer el archivo. Cierre esta página y vuelva a intentarlo.");
  }
}
