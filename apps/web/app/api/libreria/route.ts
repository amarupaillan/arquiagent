import { z } from "zod";

import { getAccess } from "../../../lib/auth/session";
import { jsonError } from "../../../lib/http";
import { listProducts } from "../../../lib/library/store";
import { FAMILIES } from "../../../lib/library/types";
import { explain } from "../../../lib/plans/api";
import { createServerSupabase } from "../../../lib/supabase/server";

const Query = z.object({
  texto: z.string().max(200).default(""),
  familia: z.enum(FAMILIES).optional(),
  /** Ids separados por coma: los productos de un plano, para la maqueta. */
  ids: z
    .string()
    .transform((raw) => raw.split(","))
    .pipe(z.array(z.uuid()).max(100))
    .optional(),
});

/** Productos de la librería. La ve cualquiera de la organización. */
export async function GET(request: Request): Promise<Response> {
  const { member } = await getAccess();
  if (!member) return jsonError(401, "NO_SESSION", "Su sesión venció. Vuelva a ingresar.");
  const query = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return jsonError(400, "INVALID", "No entendí esa búsqueda.");
  const { texto, familia, ids } = query.data;
  try {
    const db = await createServerSupabase();
    const products = await listProducts(db, member, { text: texto, family: familia, ids });
    return Response.json({ products });
  } catch (error) {
    const { status, code, message } = explain(error);
    return jsonError(status, code, message);
  }
}
