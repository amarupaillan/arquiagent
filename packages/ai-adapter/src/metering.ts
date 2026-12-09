import { AiError, type AiProvider, type ObjectRequest, type ObjectResponse } from "./types.ts";
import { estimateUsd, type PriceTable } from "./pricing.ts";

/** Metadatos de negocio que acompañan cada llamada (no los envía el proveedor). */
export interface CallMeta {
  orgId: string;
  projectId?: string | null;
  /** Propósito: "interpret" | "retry" | "scene" | "voice". */
  purpose: string;
}

/** Una fila de costo por llamada. `usd` ya viene estimado con la tabla de precios. */
export interface CallRecord extends CallMeta {
  source: "llm" | "stt";
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  usd: number;
  ok: boolean;
  /** Código de error, si la llamada falló. Nunca contiene la respuesta del proveedor. */
  errorCode?: string;
  at: string;
}

/** Destino de los registros de costo (p. ej. `cost_ledger`). */
export interface CostSink {
  record(entry: CallRecord): Promise<void> | void;
}

export interface MeteredAi {
  generateObject(request: ObjectRequest, meta: CallMeta): Promise<ObjectResponse>;
}

export interface MeterOptions {
  provider: AiProvider;
  prices: PriceTable;
  sink: CostSink;
  now?: () => Date;
  clock?: () => number;
}

/**
 * Envuelve un proveedor: mide latencia, calcula costo con la tabla de precios y
 * registra una fila por llamada, también cuando falla. Si el modelo no tiene
 * precio, no llama al proveedor (falla cerrado).
 */
export function createMeteredAi(options: MeterOptions): MeteredAi {
  const now = options.now ?? (() => new Date());
  const clock = options.clock ?? (() => performance.now());

  return {
    async generateObject(request, meta) {
      const price = options.prices[request.model];
      if (!price) {
        throw new AiError(
          "PRICE_UNKNOWN",
          `El modelo ${request.model} no tiene precio registrado.`,
        );
      }
      const started = clock();
      try {
        const response = await options.provider.generateObject(request);
        const latencyMs = Math.round(clock() - started);
        await options.sink.record({
          ...meta,
          source: "llm",
          provider: options.provider.name,
          model: response.model,
          inputTokens: response.usage.inputTokens,
          outputTokens: response.usage.outputTokens,
          latencyMs,
          usd: estimateUsd(price, response.usage),
          ok: true,
          at: now().toISOString(),
        });
        return response;
      } catch (error) {
        const latencyMs = Math.round(clock() - started);
        const code = error instanceof AiError ? error.code : "UPSTREAM";
        await options.sink.record({
          ...meta,
          source: "llm",
          provider: options.provider.name,
          model: request.model,
          inputTokens: 0,
          outputTokens: 0,
          latencyMs,
          usd: 0,
          ok: false,
          errorCode: code,
          at: now().toISOString(),
        });
        throw error;
      }
    },
  };
}
