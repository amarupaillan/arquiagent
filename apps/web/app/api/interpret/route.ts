import { handleInterpret } from "../../../lib/interpret/http.ts";
import { getServices } from "../../../lib/services.ts";

export const runtime = "nodejs";

/** Interpreta una intención (trazos en mm) y devuelve una propuesta, pregunta o nota. */
export async function POST(request: Request): Promise<Response> {
  const services = getServices();
  return handleInterpret(request, services.interpret, services.auth);
}
