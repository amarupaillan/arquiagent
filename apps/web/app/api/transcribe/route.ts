import { handleTranscribe } from "../../../lib/transcribe.ts";
import { getServices } from "../../../lib/services.ts";

export const runtime = "nodejs";

/** Voz a texto con el proveedor configurado. Sin acceso o sin clave responde 503/401 controlado. */
export async function POST(request: Request): Promise<Response> {
  const services = getServices();
  return handleTranscribe(request, {
    auth: services.auth,
    voice: services.voice,
    ledger: services.ledger,
    usdPerMinute: services.usdPerMinute,
  });
}
