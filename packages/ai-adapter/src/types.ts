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
  /** Más imágenes de la misma petición, en orden. Van después de `image`, si también viene. */
  images?: readonly ImageInput[];
  /** JSON Schema (objeto) de la salida esperada. El proveedor la fuerza como herramienta. */
  schema: Record<string, unknown>;
  toolName: string;
  maxTokens: number;
  /** Cuánto puede pensar el modelo antes de responder. Lo usa `claude-cli`; los demás lo ignoran. */
  effort?: "low" | "medium" | "high";
}

/** Todas las imágenes de una petición, en el orden en que las ve el modelo. */
export const imagesOf = ({ image, images }: ObjectRequest): readonly ImageInput[] => [
  ...(image ? [image] : []),
  ...(images ?? []),
];

/**
 * Cómo se cobra una llamada. `metered`: tokens × precio de API. `subscription`: la suscripción
 * de la CLI del dueño (D44), costo registrado en USD 0.
 */
export type Billing = "metered" | "subscription";

export interface ObjectResponse {
  output: unknown;
  usage: Usage;
  model: string;
  stopReason: string | null;
  /** Proveedor que realmente respondió (en un respaldo, el de respaldo). */
  provider?: string;
  billing?: Billing;
  /** Nombre del proveedor principal si la respuesta vino de un respaldo por límite de uso. */
  fallbackFrom?: string;
}

/** Proveedor de texto + visión con salida JSON estructurada. */
export interface AiProvider {
  readonly name: string;
  /** Por defecto `metered`. Los proveedores por CLI declaran `subscription`. */
  readonly billing?: Billing;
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
  | "NOT_CONFIGURED"
  | "UPSTREAM"
  | "BAD_OUTPUT"
  | "PRICE_UNKNOWN"
  | "COST_LEDGER_FAILED"
  /** Límite de uso de la suscripción alcanzado. Único código que activa el respaldo. */
  | "USAGE_LIMIT";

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
