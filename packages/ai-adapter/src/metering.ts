import {
  AiError,
  type AiProvider,
  type ObjectRequest,
  type ObjectResponse,
  type Usage,
} from "./types.ts";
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

/**
 * La llamada al proveedor fue exitosa pero su costo no quedó registrado. No se
 * reintenta la llamada al modelo ni se registra una fila falsa de costo cero.
 * Lleva el costo real y la respuesta para que quien llama decida (no aplicar nada).
 */
export class CostLedgerError extends AiError {
  readonly usd: number;
  /** Respuesta del proveedor si la llamada fue exitosa; null si el fallo fue del proveedor. */
  readonly response: ObjectResponse | null;
  /** Código del fallo original del proveedor, si lo hubo (la causa queda oculta tras este error). */
  readonly originalCode: string | null;

  constructor(
    message: string,
    usd: number,
    response: ObjectResponse | null,
    originalCode: string | null = null,
  ) {
    super("COST_LEDGER_FAILED", message, response?.usage);
    this.name = "CostLedgerError";
    this.usd = usd;
    this.response = response;
    this.originalCode = originalCode;
  }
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
 * Envuelve un proveedor: mide latencia, calcula costo y registra una fila por
 * llamada. Si la llamada falla se registra la fila de fallo con los tokens que
 * devolvió el proveedor (si los hubo). Si el libro de costos falla, se reintenta
 * una vez y, si sigue fallando, se lanza CostLedgerError con el costo real.
 */
export function createMeteredAi(options: MeterOptions): MeteredAi {
  const now = options.now ?? (() => new Date());
  const clock = options.clock ?? (() => performance.now());

  const writeRow = async (row: CallRecord): Promise<boolean> => {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        await options.sink.record(row);
        return true;
      } catch {
        // Segundo intento; después se informa como COST_LEDGER_FAILED.
      }
    }
    return false;
  };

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
      let response: ObjectResponse;
      try {
        response = await options.provider.generateObject(request);
      } catch (error) {
        const usage: Usage | undefined = error instanceof AiError ? error.usage : undefined;
        const usd = usage ? estimateUsd(price, usage) : 0;
        const failureCode = error instanceof AiError ? error.code : "UPSTREAM";
        const written = await writeRow({
          ...meta,
          source: "llm",
          provider: options.provider.name,
          model: request.model,
          inputTokens: usage?.inputTokens ?? 0,
          outputTokens: usage?.outputTokens ?? 0,
          latencyMs: Math.round(clock() - started),
          usd,
          ok: false,
          errorCode: failureCode,
          at: now().toISOString(),
        });
        if (!written) {
          // El fallo del proveedor no se oculta: el costo sin registrar se reporta con su código original.
          throw new CostLedgerError(
            "No se pudo registrar el costo de un intento fallido del modelo.",
            usd,
            null,
            failureCode,
          );
        }
        throw error;
      }

      const latencyMs = Math.round(clock() - started);
      const usd = estimateUsd(price, response.usage);
      const written = await writeRow({
        ...meta,
        source: "llm",
        provider: options.provider.name,
        model: response.model,
        inputTokens: response.usage.inputTokens,
        outputTokens: response.usage.outputTokens,
        latencyMs,
        usd,
        ok: true,
        at: now().toISOString(),
      });
      if (!written) {
        throw new CostLedgerError(
          "No se pudo registrar el costo de la llamada al modelo. La respuesta no se usa.",
          usd,
          response,
        );
      }
      return response;
    },
  };
}
