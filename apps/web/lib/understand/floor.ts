import type { Hit, PlanDoc } from "@arquiagent/plan-contract";

/** Lo que se tocó cuando ahí no hay ni siquiera un recinto. */
export const FLOOR_ID = "suelo";

/** Tocó un lugar vacío del plano, no una pieza. */
export const onFloor = (doc: PlanDoc, { entity_id }: Hit): boolean =>
  entity_id === FLOOR_ID || Object.hasOwn(doc.spaces, entity_id);
