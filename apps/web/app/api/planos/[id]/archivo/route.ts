import { z } from "zod";

import { noticePage } from "../../../../../lib/plans/notice";
import { savedVersion } from "../../../../../lib/plans/saved-version";
import {
  renderSheet,
  sheetFileName,
  sheetPayload,
  sheetResponse,
} from "../../../../../lib/plans/sheet-file";

const Query = z.object({ version: z.uuid(), formato: z.enum(["pdf", "dxf"]) });

/** Una versión guardada, como lámina PDF o como DXF. No cambia nada: se puede recargar. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const query = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  const data = await savedVersion((await context.params).id, query.data?.version);
  if (data instanceof Response) return data;
  if (!query.success) return noticePage(404, "Ese plano no existe.");
  const format = query.data.formato;
  try {
    const file = await renderSheet(sheetPayload(format, data));
    return sheetResponse(file, format, sheetFileName(data.name, data.version, format));
  } catch (error) {
    const reason = error instanceof Error ? error.message : "desconocido";
    console.error(JSON.stringify({ event: "sheet_export_failed", format, reason }));
    return noticePage(500, "No pude hacer el archivo. Cierre esta página y vuelva a intentarlo.");
  }
}
