import type { PlanDoc } from "@arquiagent/plan-contract";
import { docsEqual } from "@arquiagent/plan-core";
import { applySceneOps, SceneDoc, type SceneOp } from "@arquiagent/scene-core";

/** Las terminaciones se guardan en este equipo hasta que la base tenga dónde. */
export const keyOf = (planId: string): string => `maqueta:${planId}`;

/** Lo guardado. null: no hay nada, o no se puede leer. */
export function savedScene(planId: string): SceneDoc | null {
  try {
    const text = window.localStorage.getItem(keyOf(planId));
    const read = text === null ? null : SceneDoc.safeParse(JSON.parse(text));
    return read?.success ? read.data : null;
  } catch {
    return null;
  }
}

/** false: no se pudo guardar. Se ve igual; solo que no queda para la próxima vez. */
export function saveScene(planId: string, scene: SceneDoc): boolean {
  try {
    window.localStorage.setItem(keyOf(planId), JSON.stringify(scene));
    return true;
  } catch {
    return false;
  }
}

interface Place {
  plan: PlanDoc;
  proposal: PlanDoc | null;
}
/** Una terminación puesta: cómo se saca, y qué plano había. */
export interface Step extends Place {
  inverse: readonly SceneOp[];
}

const same = (a: PlanDoc | null, b: PlanDoc | null): boolean =>
  a === b || (a !== null && b !== null && docsEqual(a, b));

/**
 * ¿Lo último que hizo fue poner esa terminación? Si después cambió el plano, "Deshacer" es del plano.
 * Compara lo dibujado: el mismo plano llega del servidor como otro objeto cada vez.
 */
export const isLast = (step: Step | undefined, now: Place): step is Step =>
  step !== undefined && same(step.plan, now.plan) && same(step.proposal, now.proposal);

/** Saca solo lo que puso ese paso: lo que se haya puesto desde otra pestaña se queda. */
export function takeBack(scene: SceneDoc, step: Step): SceneDoc {
  const result = applySceneOps(scene, step.inverse);
  return result.ok ? result.scene : scene;
}
