import type { PlanDoc } from "@arquiagent/plan-contract";
import { type Described, describePlan, type SceneDoc } from "@arquiagent/scene-core";

let last: { plan: PlanDoc; scene: SceneDoc; made: Described } | null = null;

/** De qué está hecho todo. Elegir otra pieza del mismo plano no lo calcula de nuevo. */
export function describedOf(plan: PlanDoc, scene: SceneDoc): Described {
  if (last?.plan !== plan || last.scene !== scene) {
    last = { plan, scene, made: describePlan(plan, scene) };
  }
  return last.made;
}
