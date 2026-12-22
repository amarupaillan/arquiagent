import type { PlanCard } from "./list";

/** Del último que cambió al más antiguo. */
export const byLastChange = <P extends PlanCard>(plans: readonly P[]): P[] =>
  [...plans].sort((p, q) => Date.parse(q.updatedAt) - Date.parse(p.updatedAt));

export interface HomeView {
  recent: PlanCard[];
  /** Planos con una propuesta en azul que nadie ha aceptado ni deshecho. */
  toDecide: PlanCard[];
  /** Los últimos planos en que se pidió algo. */
  said: PlanCard[];
}

export function homeOf(plans: readonly PlanCard[]): HomeView {
  const sorted = byLastChange(plans);
  return {
    recent: sorted.slice(0, 4),
    toDecide: sorted.filter((plan) => plan.pending).slice(0, 6),
    said: sorted.filter((plan) => plan.lastSaid !== null).slice(0, 5),
  };
}
