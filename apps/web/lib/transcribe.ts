import { AiError, type VoiceProvider } from "@arquiagent/ai-adapter";

import { gate, type AuthPort } from "./auth.ts";
import type { CostLedgerWriter } from "./costs/ledger.ts";
import { jsonError } from "./http.ts";

export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

export interface TranscribeDeps {
  auth: AuthPort | null;
  voice: VoiceProvider | null;
  ledger: CostLedgerWriter;
  /** Precio por minuto de audio (STT_USD_PER_MINUTE). Si falta, el costo queda en 0 y se marca. */
  usdPerMinute: number | null;
  now?: () => Date;
}

/**
 * Lee el cuerpo con tope de bytes sin confiar en Content-Length (puede faltar o mentir
 * en cuerpos chunked). Devuelve null si el cuerpo supera el tope.
 */
export async function readCapped(
  body: ReadableStream<Uint8Array> | null,
  max: number,
): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Handler de `POST /api/transcribe?project_id=&language=es`. Cuerpo: audio crudo con
 * `Content-Type: audio/*`. La organización sale de la sesión autorizada.
 */
export async function handleTranscribe(request: Request, deps: TranscribeDeps): Promise<Response> {
  const url = new URL(request.url);
  const projectId = url.searchParams.get("project_id");
  const language = url.searchParams.get("language") ?? "es";
  if (!projectId) {
    return jsonError(400, "BAD_REQUEST", "Falta project_id.");
  }
  const access = await gate(deps.auth, request, projectId);
  if (!access.ok) return access.response;

  const mimeType = request.headers.get("content-type") ?? "";
  if (!mimeType.startsWith("audio/")) {
    return jsonError(415, "UNSUPPORTED_MEDIA", "Se esperaba audio (Content-Type audio/*).");
  }
  const audio = await readCapped(request.body, MAX_AUDIO_BYTES);
  if (audio === null) {
    return jsonError(413, "TOO_LARGE", "El audio supera 10 MB.");
  }
  if (audio.byteLength === 0) {
    return jsonError(400, "BAD_REQUEST", "Audio vacío.");
  }
  if (!deps.voice) {
    return jsonError(
      503,
      "STT_NOT_CONFIGURED",
      "La voz a texto no está configurada (falta STT_API_KEY).",
    );
  }

  let result: Awaited<ReturnType<VoiceProvider["transcribe"]>>;
  try {
    result = await deps.voice.transcribe({ audio, mimeType, language });
  } catch (error) {
    if (error instanceof AiError && error.code === "NOT_CONFIGURED") {
      return jsonError(503, "STT_NOT_CONFIGURED", "La voz a texto no está configurada.");
    }
    return jsonError(502, "STT_UNAVAILABLE", "El servicio de voz no respondió. Intenta de nuevo.");
  }

  // Tras transcribir, un fallo del libro de costos NO se reporta como STT_UNAVAILABLE:
  // reintentar la transcripción volvería a cobrar. Código distinto, sin reintento.
  const minutes = result.durationSeconds / 60;
  const priced = deps.usdPerMinute !== null;
  try {
    await deps.ledger.insert({
      org_id: access.scope.orgId,
      project_id: projectId,
      source: "stt",
      provider: priced ? deps.voice.name : `${deps.voice.name}(precio-pendiente)`,
      ref: JSON.stringify({ model: result.model, seconds: result.durationSeconds }),
      usd: priced ? Math.round(minutes * (deps.usdPerMinute ?? 0) * 1e6) / 1e6 : 0,
      at: (deps.now ?? (() => new Date()))().toISOString(),
    });
  } catch {
    return jsonError(
      500,
      "COST_LEDGER_FAILED",
      "Se transcribió, pero no se registró el costo. No reintentes automáticamente: volver a transcribir cobraría de nuevo.",
    );
  }
  return Response.json({ text: result.text, duration_seconds: result.durationSeconds });
}
