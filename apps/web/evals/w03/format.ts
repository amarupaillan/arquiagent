import type { Op } from "@arquiagent/ops-schema";

/**
 * Formato del banco de pruebas W03 (30 croquis reales del arquitecto).
 *
 * Carpeta: apps/web/evals/banco-w03/
 *   manifest.json            → versión y lista de croquis (ver BankManifest)
 *   croquis/<id>.json        → trazos en mm, documento de plano y resultado esperado
 *   respuestas/<id>.json     → salida del modelo grabada (regresión sin costo)
 *
 * Un croquis se cuenta como "aceptado sin editar" si la propuesta tiene status
 * "proposal" y sus ops son iguales (JSON canónico) a `expected_ops`.
 */
export const BANK_DIR_NAME = "banco-w03";
export const BANK_VERSION = 1;

export interface BankCaseFile {
  id: string;
  strokes: Array<{ id: string; points: Array<{ x: number; y: number }> }>;
  /** Plano de entrada (forma de `Doc` de plan-core). */
  doc: unknown;
  transcript?: string;
  selected_id?: string;
  expected_ops: Op[];
}

export interface BankManifest {
  version: number;
  cases: Array<{ id: string; file: string; recorded: string }>;
}

export interface RecordedReply {
  output: unknown;
  usage: { inputTokens: number; outputTokens: number };
  model?: string;
}

export const TARGETS = {
  minAcceptanceRate: 0.85,
  maxP95LatencyMs: 3000,
  maxMeanCostUsd: 0.01,
} as const;
