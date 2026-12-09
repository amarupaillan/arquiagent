import {
  AiError,
  type TranscribeRequest,
  type TranscribeResponse,
  type VoiceProvider,
} from "../types.ts";

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface DeepgramOptions {
  apiKey?: string;
  /** Modelo de Deepgram. Por defecto "nova-3". Verificar soporte de español antes de producción. */
  model?: string;
  fetchImpl?: FetchLike;
}

interface DeepgramResponse {
  metadata?: { duration?: number };
  results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> };
}

/**
 * Voz a texto con Deepgram (D23) por su API REST, sin SDK. Sin clave responde
 * NOT_CONFIGURED y no hace ninguna petición.
 */
export function createDeepgramVoiceProvider(options: DeepgramOptions): VoiceProvider {
  const model = options.model ?? "nova-3";
  const fetchImpl: FetchLike = options.fetchImpl ?? ((url, init) => fetch(url, init));

  return {
    name: "deepgram",
    async transcribe(request: TranscribeRequest): Promise<TranscribeResponse> {
      if (!options.apiKey) {
        throw new AiError("NOT_CONFIGURED", "Falta DEEPGRAM_API_KEY (STT_API_KEY).");
      }
      // mip_opt_out=true: fuera del programa de mejora de modelos, retención cero (docs de Deepgram).
      const params = new URLSearchParams({
        model,
        language: request.language,
        smart_format: "true",
        mip_opt_out: "true",
      });
      let response: Response;
      try {
        response = await fetchImpl(`https://api.deepgram.com/v1/listen?${params.toString()}`, {
          method: "POST",
          headers: {
            Authorization: `Token ${options.apiKey}`,
            "Content-Type": request.mimeType,
          },
          body: request.audio as unknown as NonNullable<RequestInit["body"]>,
        });
      } catch {
        throw new AiError("UPSTREAM", "No se pudo contactar al servicio de voz.");
      }
      if (!response.ok) {
        throw new AiError("UPSTREAM", `El servicio de voz respondió ${response.status}.`);
      }
      const body = (await response.json()) as DeepgramResponse;
      const transcript = body.results?.channels?.[0]?.alternatives?.[0]?.transcript;
      if (typeof transcript !== "string") {
        throw new AiError("BAD_OUTPUT", "La respuesta de voz no trae transcripción.");
      }
      return {
        text: transcript.trim(),
        durationSeconds: body.metadata?.duration ?? 0,
        model,
      };
    },
  };
}

/** Voz simulada para tests: devuelve un texto fijo y una duración. */
export function createFakeVoiceProvider(text: string, durationSeconds = 0): VoiceProvider {
  return {
    name: "fake-voice",
    async transcribe() {
      return { text, durationSeconds, model: "fake-voice" };
    },
  };
}
