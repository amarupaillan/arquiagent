import { AiError, type VoiceProvider } from "@arquiagent/ai-adapter";

import { jsonError } from "./interpret/http.ts";
import type { CostLedgerWriter } from "./costs/ledger.ts";

export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

export interface TranscribeDeps {
  voice: VoiceProvider | null;
  ledger: CostLedgerWriter;
  /** Precio por minuto de audio (STT_USD_PER_MINUTE). Si falta, el costo queda en 0 y se marca. */
  usdPerMinute: number | null;
  now?: () => Date;
}

/**
 * Handler de `POST /api/transcribe?org_id=&project_id=&language=es`. Cuerpo: audio
 * crudo con `Content-Type: audio/*`. Sin proveedor responde 503 controlado.
 */
export async function handleTranscribe(request: Request, deps: TranscribeDeps): Promise<Response> {
  const url = new URL(request.url);
  const orgId = url.searchParams.get("org_id");
  const projectId = url.searchParams.get("project_id");
  const language = url.searchParams.get("language") ?? "es";
  if (!orgId || !projectId) {
    return jsonError(400, "BAD_REQUEST", "Faltan org_id y project_id.");
  }
  const mimeType = request.headers.get("content-type") ?? "";
  if (!mimeType.startsWith("audio/")) {
    return jsonError(415, "UNSUPPORTED_MEDIA", "Se esperaba audio (Content-Type audio/*).");
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_AUDIO_BYTES) {
    return jsonError(413, "TOO_LARGE", "El audio supera 10 MB.");
  }
  const audio = new Uint8Array(await request.arrayBuffer());
  if (audio.byteLength === 0 || audio.byteLength > MAX_AUDIO_BYTES) {
    return jsonError(400, "BAD_REQUEST", "Audio vacío o demasiado grande.");
  }
  if (!deps.voice) {
    return jsonError(
      503,
      "STT_NOT_CONFIGURED",
      "La voz a texto no está configurada (falta STT_API_KEY).",
    );
  }

  try {
    const result = await deps.voice.transcribe({ audio, mimeType, language });
    const minutes = result.durationSeconds / 60;
    const priced = deps.usdPerMinute !== null;
    await deps.ledger.insert({
      org_id: orgId,
      project_id: projectId,
      source: "stt",
      provider: priced ? deps.voice.name : `${deps.voice.name}(precio-pendiente)`,
      ref: JSON.stringify({ model: result.model, seconds: result.durationSeconds }),
      usd: priced ? Math.round(minutes * (deps.usdPerMinute ?? 0) * 1e6) / 1e6 : 0,
      at: (deps.now ?? (() => new Date()))().toISOString(),
    });
    return Response.json({ text: result.text, duration_seconds: result.durationSeconds });
  } catch (error) {
    if (error instanceof AiError && error.code === "NOT_CONFIGURED") {
      return jsonError(503, "STT_NOT_CONFIGURED", "La voz a texto no está configurada.");
    }
    return jsonError(502, "STT_UNAVAILABLE", "El servicio de voz no respondió. Intenta de nuevo.");
  }
}
