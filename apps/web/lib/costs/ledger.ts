import type { CallRecord, CostSink } from "@arquiagent/ai-adapter";

/**
 * Fila de `cost_ledger` (docs/DATA_MODEL.md). La tabla de W09 todavía no existe en
 * este repo: la escritura real queda detrás de `CostLedgerWriter`. Tokens y latencia
 * no tienen columna en el esquema actual; van codificados en `ref` (JSON) y también
 * en la propuesta. Ver docs/pendientes/w13-decisiones.md.
 */
export interface CostLedgerRow {
  org_id: string;
  project_id: string | null;
  source: "llm" | "stt";
  provider: string | null;
  ref: string;
  usd: number;
  at: string;
}

export interface CostLedgerWriter {
  insert(row: CostLedgerRow): Promise<void>;
}

/** Convierte cada llamada a modelo en una fila de `cost_ledger`. */
export function llmLedgerSink(writer: CostLedgerWriter): CostSink {
  return {
    async record(entry: CallRecord) {
      await writer.insert({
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
        }),
        usd: entry.usd,
        at: entry.at,
      });
    },
  };
}

/** Escritor en memoria para pruebas y el piloto local. */
export function createMemoryLedger(): CostLedgerWriter & { rows: CostLedgerRow[] } {
  const rows: CostLedgerRow[] = [];
  return {
    rows,
    async insert(row) {
      rows.push(row);
    },
  };
}
