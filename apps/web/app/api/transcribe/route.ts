import { handleTranscribe } from "../../../lib/transcribe.ts";
import { getServicesResult } from "../../../lib/services.ts";
import { jsonError } from "../../../lib/http.ts";

export const runtime = "nodejs";

/** Voz a texto con el proveedor configurado. Sin acceso o sin clave responde 503/401 controlado. */
export async function POST(request: Request): Promise<Response> {
  const result = getServicesResult();
  if (!result.ok) return jsonError(503, result.code, result.message);
  const services = result.services;
  return handleTranscribe(request, {
    auth: services.auth,
    voice: services.voice,
    ledger: services.ledger,
    usdPerMinute: services.usdPerMinute,
  });
}
