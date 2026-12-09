import { canonicalJson } from "@arquiagent/plan-core";
import type { Op } from "@arquiagent/ops-schema";

import { TARGETS } from "./format.ts";

export interface CaseResult {
  id: string;
  status: "proposal" | "question" | "note";
  ops: Op[];
  expectedOps: Op[];
  latencyMs: number;
  costUsd: number;
}

export interface EvalSummary {
  total: number;
  acceptedWithoutEdit: number;
  acceptanceRate: number;
  p95LatencyMs: number;
  meanCostUsd: number;
  meetsTargets: boolean;
  failures: string[];
}

/** Percentil 95 por rango más cercano (determinista). */
export function p95(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil(0.95 * sorted.length) - 1;
  return sorted[Math.max(0, rank)]!;
}

/** Métricas de A5: aceptación sin editar ≥ 85 %, p95 < 3 s, costo medio < USD 0,01 por intención. */
export function summarize(results: readonly CaseResult[]): EvalSummary {
  const accepted = results.filter(
    (r) => r.status === "proposal" && canonicalJson(r.ops) === canonicalJson(r.expectedOps),
  ).length;
  const total = results.length;
  const acceptanceRate = total === 0 ? 0 : accepted / total;
  const latency = p95(results.map((r) => r.latencyMs));
  const meanCost = total === 0 ? 0 : results.reduce((sum, r) => sum + r.costUsd, 0) / total;
  const failures: string[] = [];
  if (acceptanceRate < TARGETS.minAcceptanceRate)
    failures.push(`aceptación ${(acceptanceRate * 100).toFixed(1)} % < 85 %`);
  if (latency >= TARGETS.maxP95LatencyMs) failures.push(`p95 ${latency} ms >= 3000 ms`);
  if (meanCost >= TARGETS.maxMeanCostUsd)
    failures.push(`costo medio USD ${meanCost.toFixed(4)} >= 0,01`);
  return {
    total,
    acceptedWithoutEdit: accepted,
    acceptanceRate,
    p95LatencyMs: latency,
    meanCostUsd: meanCost,
    meetsTargets: failures.length === 0,
    failures,
  };
}
