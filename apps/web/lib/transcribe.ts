import { randomUUID } from "node:crypto";

import {
  AiError,
  type LedgerFailureEvent,
  type Logger,
  type VoiceProvider,
} from "@arquiagent/ai-adapter";

import { gate, type AuthPort } from "./auth.ts";
import type { CostLedgerWriter } from "./costs/ledger.ts";
import { jsonError, readCapped } from "./http.ts";
import { parseProjectId } from "./project-id.ts";

export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
/** Tope de longitud del código de idioma (p. ej. "es" o "es-CL"). */
export const MAX_LANGUAGE_LENGTH = 16;

export interface TranscribeDeps {
  auth: AuthPort | null;
  voice: VoiceProvider | null;
  ledger: CostLedgerWriter;
  /** Precio por minuto de audio (STT_USD_PER_MINUTE). Si falta, el costo queda en 0 y se marca. */
  usdPerMinute: number | null;
  now?: () => Date;
  /** Dice si la organización ya gastó el tope del día. Sin él no hay tope. */
  overLimit?: (orgId: string) => Promise<boolean>;
  /** Log de costos perdidos. Por defecto, stderr en JSON. Nunca recibe audio ni transcripción. */
  logger?: Logger;
}

/**
 * Handler de `POST /api/transcribe?project_id=&language=es` (o header `x-project-id`).
 * Cuerpo: audio crudo con `Content-Type: audio/*`. La organización sale de la sesión.
 */
export async function handleTranscribe(request: Request, deps: TranscribeDeps): Promise<Response> {
  const url = new URL(request.url);
  const projectId = parseProjectId(
    url.searchParams.get("project_id") ?? request.headers.get("x-project-id"),
  );
  if (!projectId) {
    return jsonError(400, "BAD_REQUEST", "project_id es obligatorio y debe ser un UUID.");
  }
  const access = await gate(deps.auth, request, projectId);
  if (!access.ok) return access.response;

  const language = url.searchParams.get("language") ?? "es";
  if (language.length === 0 || language.length > MAX_LANGUAGE_LENGTH) {
    return jsonError(
      400,
      "BAD_REQUEST",
      `language debe tener entre 1 y ${MAX_LANGUAGE_LENGTH} caracteres.`,
    );
  }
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

  if (await deps.overLimit?.(access.scope.orgId)) {
    return jsonError(429, "DAILY_LIMIT", "Hoy ya se llegó al tope de gasto en IA.");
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

  // Tras transcribir, un fallo del libro NO se reporta como STT_UNAVAILABLE: reintentar
  // volvería a cobrar. Código distinto, sin reintento, y log de costo sin audio ni texto.
  const minutes = result.durationSeconds / 60;
  const priced = deps.usdPerMinute !== null;
  const usd = priced ? Math.round(minutes * (deps.usdPerMinute ?? 0) * 1e6) / 1e6 : 0;
  const requestId = randomUUID();
  try {
    await deps.ledger.insert({
      request_id: requestId,
      org_id: access.scope.orgId,
      project_id: projectId,
      source: "stt",
      provider: priced ? deps.voice.name : `${deps.voice.name}(precio-pendiente)`,
      ref: JSON.stringify({ model: result.model, seconds: result.durationSeconds }),
      usd,
      at: (deps.now ?? (() => new Date()))().toISOString(),
    });
  } catch {
    const logger: Logger = deps.logger ?? ((event) => console.error(JSON.stringify(event)));
    const event: LedgerFailureEvent = {
      level: "error",
      event: "cost_ledger_failed",
      request_id: requestId,
      provider: deps.voice.name,
      model: result.model,
      purpose: "voice",
      input_tokens: 0,
      output_tokens: 0,
      usd,
      original_code: null,
    };
    logger(event);
    return Response.json(
      {
        error: {
          code: "COST_LEDGER_FAILED",
          message:
            "Se transcribió, pero no se registró el costo. No reintentes automáticamente: volver a transcribir cobraría de nuevo.",
          original_code: null,
        },
      },
      { status: 500 },
    );
  }
  return Response.json({ text: result.text, duration_seconds: result.durationSeconds });
}
