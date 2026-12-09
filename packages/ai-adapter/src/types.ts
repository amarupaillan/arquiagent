/**
 * Contrato del proveedor de IA (visión + texto) y de voz a texto.
 * Único punto de entrada para el resto del repo: ningún SDK de proveedor se
 * importa fuera de `packages/ai-adapter` (AGENTS.md, D12).
 */

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export interface ImageInput {
  mediaType: "image/png" | "image/jpeg";
  /** Contenido en base64, sin prefijo `data:`. */
  base64: string;
}

export interface ObjectRequest {
  model: string;
  system: string;
  prompt: string;
  image?: ImageInput;
  /** JSON Schema (objeto) de la salida esperada. El proveedor la fuerza como herramienta. */
  schema: Record<string, unknown>;
  toolName: string;
  maxTokens: number;
}

export interface ObjectResponse {
  output: unknown;
  usage: Usage;
  model: string;
  stopReason: string | null;
}

/** Proveedor de texto + visión con salida JSON estructurada. */
export interface AiProvider {
  readonly name: string;
  generateObject(request: ObjectRequest): Promise<ObjectResponse>;
}

export interface TranscribeRequest {
  audio: Uint8Array;
  mimeType: string;
  language: string;
}

export interface TranscribeResponse {
  text: string;
  /** Duración del audio en segundos, según el proveedor. */
  durationSeconds: number;
  model: string;
}

/** Proveedor de voz a texto. */
export interface VoiceProvider {
  readonly name: string;
  transcribe(request: TranscribeRequest): Promise<TranscribeResponse>;
}

export type AiErrorCode =
  "NOT_CONFIGURED" | "UPSTREAM" | "BAD_OUTPUT" | "PRICE_UNKNOWN" | "COST_LEDGER_FAILED";

/** Error controlado del adaptador. Nunca lleva claves ni cuerpos de respuesta. */
export class AiError extends Error {
  readonly code: AiErrorCode;
  /** Tokens realmente consumidos, si el proveedor los devolvió aunque la salida fuera inválida. */
  readonly usage: Usage | undefined;

  constructor(code: AiErrorCode, message: string, usage?: Usage) {
    super(message);
    this.name = "AiError";
    this.code = code;
    this.usage = usage;
  }
}
