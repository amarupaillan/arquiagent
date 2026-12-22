import { Op } from "@arquiagent/ops-schema";
import { readPlan } from "@arquiagent/plan-contract";
import { type Doc, emptyDoc } from "@arquiagent/plan-core";
import { z } from "zod";

import { PlanError } from "./errors";

/**
 * Documento guardado en `revision.doc`. Uno que no se entiende lanza un aviso: mostrarlo en blanco
 * haría creer que el plano se perdió, y seguir trabajando encima lo borraría de verdad.
 */
export function readDoc(raw: unknown): Doc {
  const read = readPlan(raw);
  if (read.ok) return read.plan as Doc;
  console.error(
    JSON.stringify({ event: "plan_unreadable", reason: read.reason, detail: read.detail }),
  );
  throw read.reason === "newer"
    ? new PlanError(
        409,
        "PLAN_NEWER",
        "Su plano está guardado y no se perdió nada, pero lo hizo una versión más nueva de la app y esta no lo puede abrir. Avísele a Amaru.",
      )
    : new PlanError(
        409,
        "PLAN_UNREADABLE",
        "Su plano está guardado y no se perdió nada, pero no lo pude abrir. Avísele a Amaru.",
      );
}

/** Los códigos de un plano guardado que no se entiende. */
export const isUnreadable = (error: unknown): error is PlanError =>
  error instanceof PlanError && (error.code === "PLAN_NEWER" || error.code === "PLAN_UNREADABLE");

/** `undefined`: todavía no hay ninguna versión guardada. */
export const docOrEmpty = (raw: unknown): Doc => (raw === undefined ? emptyDoc() : readDoc(raw));

/** Operaciones guardadas en `proposal.ops`. null: no se pueden usar. */
export function readOps(raw: unknown): Op[] | null {
  const parsed = z.array(Op).safeParse(raw);
  return parsed.success ? parsed.data : null;
}
