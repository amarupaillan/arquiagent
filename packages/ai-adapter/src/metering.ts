import { randomUUID } from "node:crypto";

import { estimateUsd, type PriceTable } from "./pricing.ts";
import {
  AiError,
  type AiProvider,
  type Billing,
  type ObjectRequest,
  type ObjectResponse,
  type Usage,
} from "./types.ts";

/** Metadatos de negocio que acompañan cada llamada (no los envía el proveedor). */
export interface CallMeta {
  orgId: string;
  projectId?: string | null;
  /** Propósito: "interpret" | "retry" | "scene" | "voice". */
  purpose: string;
}

/**
 * Una fila de costo por llamada. `requestId` es la clave idempotente del intento:
 * el libro debe hacer upsert por ella, así un reintento no duplica la fila.
 */
export interface CallRecord extends CallMeta {
  requestId: string;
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
  /** Proveedor principal del que se cayó por límite de uso (respaldo), si aplica. */
  fallbackFrom?: string | null;
  /** Forma de cobro del proveedor que respondió. */
  billing?: Billing;
  at: string;
}

/** Destino de los registros de costo (p. ej. `cost_ledger`). Debe ser idempotente por requestId. */
export interface CostSink {
  record(entry: CallRecord): Promise<void> | void;
}

/** Evento estructurado sin contenido de la petición ni datos personales. */
export interface LedgerFailureEvent {
  level: "error";
  event: "cost_ledger_failed";
  request_id: string;
  provider: string;
  model: string;
  purpose: string;
  input_tokens: number;
  output_tokens: number;
  usd: number;
  original_code: string | null;
}

export type Logger = (event: LedgerFailureEvent) => void;

/**
 * El costo de una llamada no quedó registrado. Lleva el costo real. `response` existe si
 * la llamada al proveedor fue exitosa; `originalCode` es el código de fallo del proveedor
 * cuando la llamada falló (p. ej. BAD_OUTPUT).
 */
export class CostLedgerError extends AiError {
  readonly usd: number;
  readonly response: ObjectResponse | null;
  readonly originalCode: string | null;
  readonly requestId: string;

  constructor(
    message: string,
    usd: number,
    response: ObjectResponse | null,
    originalCode: string | null,
    requestId: string,
  ) {
    super("COST_LEDGER_FAILED", message, response?.usage);
    this.name = "CostLedgerError";
    this.usd = usd;
    this.response = response;
    this.originalCode = originalCode;
    this.requestId = requestId;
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
  logger?: Logger;
}

/**
 * Envuelve un proveedor: mide latencia, calcula costo y registra una fila por llamada,
 * con clave idempotente. Si la llamada falla se registra la fila de fallo con los tokens
 * devueltos. Si el libro falla, se reintenta con la MISMA clave (el sink debe hacer upsert)
 * y, si sigue fallando, se emite un log estructurado y se lanza CostLedgerError.
 */
export function createMeteredAi(options: MeterOptions): MeteredAi {
  const now = options.now ?? (() => new Date());
  const clock = options.clock ?? (() => performance.now());
  const logger: Logger = options.logger ?? ((event) => console.error(JSON.stringify(event)));

  const writeRow = async (row: CallRecord): Promise<boolean> => {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        await options.sink.record(row);
        return true;
      } catch {
        // Segundo intento con la misma clave; si no confirma, se informa como COST_LEDGER_FAILED.
      }
    }
    return false;
  };

  const logLost = (row: CallRecord, originalCode: string | null): void => {
    logger({
      level: "error",
      event: "cost_ledger_failed",
      request_id: row.requestId,
      provider: row.provider,
      model: row.model,
      purpose: row.purpose,
      input_tokens: row.inputTokens,
      output_tokens: row.outputTokens,
      usd: row.usd,
      original_code: originalCode,
    });
  };

  return {
    async generateObject(request, meta) {
      const price = options.prices[request.model];
      // Un proveedor por suscripción no cobra por token: no exige precio del modelo (D44).
      if (!price && options.provider.billing !== "subscription") {
        throw new AiError(
          "PRICE_UNKNOWN",
          `El modelo ${request.model} no tiene precio registrado.`,
        );
      }
      const requestId = randomUUID();
      const started = clock();
      let response: ObjectResponse;
      try {
        response = await options.provider.generateObject(request);
      } catch (error) {
        const usage: Usage | undefined = error instanceof AiError ? error.usage : undefined;
        const failureCode = error instanceof AiError ? error.code : "UPSTREAM";
        // Sin clave la llamada nunca salió: no hay costo que registrar.
        if (error instanceof AiError && error.code === "NOT_CONFIGURED") throw error;
        const failedBilling = options.provider.billing ?? "metered";
        const row: CallRecord = {
          ...meta,
          requestId,
          source: "llm",
          provider: options.provider.name,
          model: request.model,
          inputTokens: usage?.inputTokens ?? 0,
          outputTokens: usage?.outputTokens ?? 0,
          latencyMs: Math.round(clock() - started),
          usd: usage && failedBilling === "metered" && price ? estimateUsd(price, usage) : 0,
          ok: false,
          errorCode: failureCode,
          fallbackFrom: null,
          billing: failedBilling,
          at: now().toISOString(),
        };
        if (!(await writeRow(row))) {
          logLost(row, failureCode);
          throw new CostLedgerError(
            "No se pudo registrar el costo de un intento fallido del modelo.",
            row.usd,
            null,
            failureCode,
            requestId,
          );
        }
        throw error;
      }

      const billing: Billing = response.billing ?? options.provider.billing ?? "metered";
      if (billing === "metered" && !price) {
        // Un proveedor medido sin precio no debería llegar aquí (se exige antes de llamar).
        throw new AiError(
          "PRICE_UNKNOWN",
          `El modelo ${request.model} no tiene precio registrado.`,
        );
      }
      const usd = billing === "subscription" || !price ? 0 : estimateUsd(price, response.usage);
      const row: CallRecord = {
        ...meta,
        requestId,
        source: "llm",
        provider: response.provider ?? options.provider.name,
        model: response.model,
        inputTokens: response.usage.inputTokens,
        outputTokens: response.usage.outputTokens,
        latencyMs: Math.round(clock() - started),
        usd,
        ok: true,
        fallbackFrom: response.fallbackFrom ?? null,
        billing,
        at: now().toISOString(),
      };
      if (!(await writeRow(row))) {
        logLost(row, null);
        throw new CostLedgerError(
          "No se pudo registrar el costo de la llamada al modelo. La respuesta no se usa.",
          usd,
          response,
          null,
          requestId,
        );
      }
      return response;
    },
  };
}
