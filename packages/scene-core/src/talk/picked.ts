import type { Hit, PlanDoc } from "@arquiagent/plan-contract";

import { planSolids, spacesAt, spacesOf } from "../solids.ts";
import type { Phase } from "../types.ts";
import type { Picked } from "./finish.ts";

/** What was touched, as the finish orders need it: with the space that looks at that very place. */
export function pickedAt(
  plan: PlanDoc,
  hit: Hit | undefined,
  phase: Phase = "design",
): Picked | undefined {
  if (hit === undefined) return undefined;
  const { entity_id, face } = hit;
  const solid = planSolids(plan, { phase }).solids.find((s) => s.entity === entity_id);
  if (solid === undefined) return undefined;
  const spaces = {
    wall: () => spacesAt(plan, { entity_id, ...(face ? { face } : {}), point: hit.point }, phase),
    floor: () => [entity_id],
    other: () =>
      spacesOf(plan, phase)
        .filter((s) => s.ceilings.includes(entity_id) || s.id === entity_id)
        .map((s) => s.id),
  };
  const { entity_type } = solid;
  const seen = spaces[entity_type === "wall" || entity_type === "floor" ? entity_type : "other"]();
  return { entity_id, entity_type, ...(face ? { face } : {}), spaces: seen };
}
