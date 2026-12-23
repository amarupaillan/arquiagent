import type { Op } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  finishMaterial,
  normalFinish,
  orphansOf,
  planSolids,
  SceneDoc,
  spacesOf,
} from "@arquiagent/scene-core";

/** Donde se guardaban las terminaciones antes de ir en el plano: solo en ese equipo. */
const keyOf = (planId: string): string => `maqueta:${planId}`;

type SetFinish = Extract<Op, { op: "finish.set" }>;

/**
 * Las terminaciones que este equipo guardó antes de que fueran parte del plano, listas para proponerlas.
 * Las de algo que ya no está, y las de un lugar que en el plano ya tiene otra, no se traen.
 */
export function savedFinishes(planId: string, plan: PlanDoc): SetFinish[] {
  let read;
  try {
    const text = window.localStorage.getItem(keyOf(planId));
    if (text === null) return [];
    read = SceneDoc.safeParse(JSON.parse(text));
  } catch {
    return [];
  }
  if (!read.success) return [];
  const spaces = spacesOf(plan).map((space) => space.id);
  const gone = new Set(orphansOf(read.data, planSolids(plan).solids, spaces));
  return Object.entries(read.data.materials).flatMap(([target, old]): SetFinish[] => {
    if (gone.has(target) || Object.hasOwn(plan.finishes ?? {}, target)) return [];
    const finish = normalFinish(old);
    return finishMaterial(finish) ? [{ op: "finish.set", target, finish }] : [];
  });
}

export function forgetSaved(planId: string): void {
  try {
    window.localStorage.removeItem(keyOf(planId));
  } catch {
    // Sin permiso para guardar tampoco había nada que olvidar.
  }
}
