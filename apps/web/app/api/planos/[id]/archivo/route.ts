import type { IfcProduct } from "@arquiagent/scene-core";
import { z } from "zod";

import { getAccess } from "../../../../../lib/auth/session";
import { listProducts } from "../../../../../lib/library/store";
import { noticePage } from "../../../../../lib/plans/notice";
import { savedVersion } from "../../../../../lib/plans/saved-version";
import {
  ifcPayload,
  renderSheet,
  type SheetData,
  sheetFileName,
  sheetPayload,
  sheetResponse,
} from "../../../../../lib/plans/sheet-file";
import { createServerSupabase } from "../../../../../lib/supabase/server";

const Query = z.object({ version: z.uuid(), formato: z.enum(["pdf", "dxf", "ifc"]) });

/** Una versión guardada, como lámina PDF, DXF o modelo IFC. No cambia nada: se puede recargar. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const query = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  const { id } = await context.params;
  const data = await savedVersion(id, query.data?.version);
  if (data instanceof Response) return data;
  if (!query.success) return noticePage(404, "Ese plano no existe.");
  const format = query.data.formato;
  try {
    const file =
      format === "ifc"
        ? await renderSheet(ifcPayload(id, data, await productsOf(data)), process.env, "ifc_export")
        : await renderSheet(sheetPayload(format, data));
    return sheetResponse(file, format, sheetFileName(data.name, data.version, format));
  } catch (error) {
    const reason = error instanceof Error ? error.message : "desconocido";
    console.error(JSON.stringify({ event: "sheet_export_failed", format, reason }));
    const hint = format === "ifc" ? " La primera vez que se pide un IFC hace falta internet." : "";
    return noticePage(
      500,
      `No pude hacer el archivo.${hint} Cierre esta página y vuelva a intentarlo.`,
    );
  }
}

/** Marca y modelo de los equipos que son un producto de la librería. */
async function productsOf(data: SheetData): Promise<Map<string, IfcProduct>> {
  const ids = Object.values(data.doc.equipment)
    .map((piece) => piece.catalog_id)
    .filter((id) => z.uuid().safeParse(id).success) as string[];
  const { member } = await getAccess();
  if (ids.length === 0 || !member) return new Map();
  const products = await listProducts(await createServerSupabase(), member, { ids });
  return new Map(products.map((item) => [item.id, item]));
}
