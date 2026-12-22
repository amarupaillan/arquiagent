import type { CallRecord, CostSink } from "@arquiagent/ai-adapter";

/**
 * Fila de `cost_ledger` (docs/DATA_MODEL.md). `request_id` es la clave idempotente de la
 * llamada: en Postgres debe ser UNIQUE y la escritura debe ser upsert. La tabla de W09 aún
 * no existe; por ahora se usa `createMemoryLedger`, que ya respeta esa regla.
 * Tokens y latencia van codificados en `ref` (JSON) hasta que exista su columna.
 */
export interface CostLedgerRow {
  request_id: string;
  org_id: string;
  project_id: string | null;
  source: "llm" | "stt" | "scrape";
  provider: string | null;
  ref: string;
  usd: number;
  at: string;
}

export interface CostLedgerWriter {
  /** Upsert por request_id: insertar dos veces la misma clave deja una sola fila. */
  insert(row: CostLedgerRow): Promise<void>;
}

/** Convierte cada llamada a modelo en una fila de `cost_ledger`. */
export function llmLedgerSink(writer: CostLedgerWriter): CostSink {
  return {
    async record(entry: CallRecord) {
      await writer.insert({
        request_id: entry.requestId,
        org_id: entry.orgId,
        project_id: entry.projectId ?? null,
        source: entry.source,
        provider: entry.provider,
        ref: JSON.stringify({
          model: entry.model,
          purpose: entry.purpose,
          ok: entry.ok,
          error: entry.errorCode ?? null,
          input_tokens: entry.inputTokens,
          output_tokens: entry.outputTokens,
          latency_ms: entry.latencyMs,
          billing: entry.billing ?? "metered",
          fallback_from: entry.fallbackFrom ?? null,
        }),
        usd: entry.usd,
        at: entry.at,
      });
    },
  };
}

/** Escritor en memoria con upsert por request_id. Para pruebas y el piloto local. */
export function createMemoryLedger(): CostLedgerWriter & { rows: CostLedgerRow[] } {
  const rows: CostLedgerRow[] = [];
  return {
    rows,
    async insert(row) {
      if (rows.some((existing) => existing.request_id === row.request_id)) return;
      rows.push(row);
    },
  };
}
