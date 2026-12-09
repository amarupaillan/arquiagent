import type { Op } from "@arquiagent/ops-schema";

/** Intención tal como llega (trazos ya en mm) y su contexto. Inmutable una vez guardada. */
export interface IntentRow {
  id: string;
  orgId: string;
  projectId: string;
  strokes: unknown;
  transcript: string | null;
  selectedId: string | null;
  createdAt: string;
}

/** Propuesta de la IA para una intención: modelo, latencia, costo y tokens. */
export interface ProposalRow {
  id: string;
  intentId: string;
  status: "proposal" | "question" | "note";
  ops: Op[];
  question: unknown | null;
  reading: string | null;
  adjustError: { code: string; message: string } | null;
  confidence: number;
  model: string;
  attempts: number;
  latencyMs: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
}

/**
 * Persistencia de intenciones y propuestas. La implementación en Postgres depende
 * de la migración de W09 (pendiente en `docs/pendientes/w13-decisiones.md`).
 */
export interface InterpretStore {
  saveIntent(row: IntentRow): Promise<void>;
  saveProposal(row: ProposalRow): Promise<void>;
}

/** Almacén en memoria: sirve para pruebas y para el piloto local hasta que exista la base. */
export function createMemoryStore(): InterpretStore & {
  intents: IntentRow[];
  proposals: ProposalRow[];
} {
  const intents: IntentRow[] = [];
  const proposals: ProposalRow[] = [];
  return {
    intents,
    proposals,
    async saveIntent(row) {
      intents.push(row);
    },
    async saveProposal(row) {
      proposals.push(row);
    },
  };
}
