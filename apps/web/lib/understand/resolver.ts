import { readPlan } from "@arquiagent/plan-contract";
import { apply, type Doc, resolveCommand } from "@arquiagent/plan-core";

import type { Applier, Resolver } from "./types.ts";

/** Único punto de unión con el cálculo, que vive en `plan-core`. */
export const planResolver: Resolver = (doc, command, view) =>
  resolveCommand(doc as unknown as Doc, command, view);

export const planApplier: Applier = (doc, ops) => {
  // `apply` trabaja sobre una copia completa: lo que la versión 1 no conoce se conserva.
  const applied = apply(doc as unknown as Doc, ops);
  if (!applied.ok) return null;
  const read = readPlan(applied.value);
  return read.ok ? read.plan : null;
};
