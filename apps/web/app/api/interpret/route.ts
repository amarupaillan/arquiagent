import { handleInterpret } from "../../../lib/interpret/http.ts";
import { getServicesResult } from "../../../lib/services.ts";
import { jsonError } from "../../../lib/http.ts";

export const runtime = "nodejs";

/** Interpreta una intención (trazos en mm) y devuelve una propuesta, pregunta o nota. */
export async function POST(request: Request): Promise<Response> {
  const result = getServicesResult();
  if (!result.ok) return jsonError(503, result.code, result.message);
  return handleInterpret(request, result.services.interpret, result.services.auth);
}
