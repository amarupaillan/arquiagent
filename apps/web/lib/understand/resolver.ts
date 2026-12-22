import { readPlan } from "@arquiagent/plan-contract";
import { apply, type Doc } from "@arquiagent/plan-core";

import type { Applier, Resolver } from "./types.ts";

/**
 * Único punto de unión con el cálculo. Cuando `plan-core` exporte `resolveCommand(doc, command, view)`
 * se importa aquí y reemplaza este null; mientras tanto la ruta responde 503 sin gastar en IA.
 */
export const planResolver: Resolver | null = null;

export const planApplier: Applier = (doc, ops) => {
  // `apply` trabaja sobre una copia completa: lo que la versión 1 no conoce se conserva.
  const applied = apply(doc as unknown as Doc, ops);
  if (!applied.ok) return null;
  const read = readPlan(applied.value);
  return read.ok ? read.plan : null;
};
