import { describe, expect, it } from "vitest";

import type { Doc } from "@arquiagent/plan-core";

import { interpretIntent } from "../../lib/interpret/pipeline";
import { harness } from "../interpret/helpers";
import { TARGETS } from "../../evals/w03/format";
import { loadBank } from "../../evals/w03/loader";
import { p95, summarize, type CaseResult } from "../../evals/w03/metrics";

const BANK_DIR = new URL("../../evals/banco-w03", import.meta.url).pathname;
const bank = loadBank(BANK_DIR);

const result = (overrides: Partial<CaseResult>): CaseResult => ({
  id: "c",
  status: "proposal",
  ops: [{ op: "wall.add", a: { x: 0, y: 0 }, b: { x: 1000, y: 0 }, thickness: 150 }],
  expectedOps: [{ op: "wall.add", a: { x: 0, y: 0 }, b: { x: 1000, y: 0 }, thickness: 150 }],
  latencyMs: 800,
  costUsd: 0.001,
  ...overrides,
});

describe("métricas de A5 (pruebas del arnés, con datos sintéticos)", () => {
  it("p95 usa el rango más cercano", () => {
    expect(p95([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBe(10);
    expect(p95([])).toBe(0);
  });

  it("cuenta aceptación solo con status proposal y ops idénticas", () => {
    const summary = summarize([
      result({ id: "a" }),
      result({ id: "b", status: "question" }),
      result({ id: "c", ops: [{ op: "wall.delete", id: "w1" }] }),
    ]);
    expect(summary.acceptedWithoutEdit).toBe(1);
    expect(summary.acceptanceRate).toBeCloseTo(1 / 3, 6);
    expect(summary.meetsTargets).toBe(false);
  });

  it("cumple las metas con 90 % de aceptación, p95 bajo 3 s y costo bajo", () => {
    const cases = Array.from({ length: 30 }, (_, i) =>
      result({ id: `c${i}`, status: i < 27 ? "proposal" : "question" }),
    );
    const summary = summarize(cases);
    expect(summary.acceptanceRate).toBeCloseTo(0.9, 6);
    expect(summary.meetsTargets).toBe(true);
    expect(summary.failures).toEqual([]);
  });

  it("marca el incumplimiento de latencia y de costo", () => {
    const summary = summarize([result({ latencyMs: 3200, costUsd: 0.02 })]);
    expect(summary.failures.join(" ")).toMatch(/p95/);
    expect(summary.failures.join(" ")).toMatch(/costo/);
    expect(TARGETS.minAcceptanceRate).toBe(0.85);
  });
});

if (bank.status === "missing") {
  // Salto explícito y visible en el reporte: el banco de 30 croquis aún no existe (Q7).
  it.skip(bank.message, () => {});
} else if (bank.status === "invalid") {
  it("el banco W03 es válido", () => {
    throw new Error(bank.message);
  });
} else {
  describe("banco W03 (regresión con respuestas grabadas, sin costo)", () => {
    it("corre cada croquis por el pipeline y cumple las metas de A5", async () => {
      const results: CaseResult[] = [];
      for (const entry of bank.cases) {
        const h = harness([{ output: entry.recorded.output, usage: entry.recorded.usage }]);
        const started = performance.now();
        const outcome = await interpretIntent(
          {
            doc: entry.case.doc as Doc,
            strokes: entry.case.strokes,
            transcript: entry.case.transcript ?? null,
            selectedId: entry.case.selected_id ?? null,
            recentIntents: [],
            catalogNames: [],
          },
          { ...h.deps, clock: () => performance.now() },
          { orgId: "bank", projectId: entry.case.id, purpose: "interpret" },
        );
        results.push({
          id: entry.case.id,
          status: outcome.status,
          ops: outcome.ops,
          expectedOps: entry.case.expected_ops,
          latencyMs: Math.round(performance.now() - started),
          costUsd: outcome.model.costUsd,
        });
      }
      const summary = summarize(results);
      expect(summary.failures).toEqual([]);
      expect(summary.meetsTargets).toBe(true);
    });
  });
}
