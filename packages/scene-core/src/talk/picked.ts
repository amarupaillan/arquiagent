import type { Hit, PlanDoc } from "@arquiagent/plan-contract";

import { zoneAt } from "../plan-scene.ts";
import { planSolids, spacesAt, spacesOf, spacesOfFloor } from "../solids.ts";
import type { Phase, Solid } from "../types.ts";
import type { Picked } from "./finish.ts";

/**
 * The solid that was touched. The floor and the ceiling of a space nobody drew a ceiling for share the
 * id of the space: the part tells them apart, or else the side that was touched.
 */
export function solidAt(solids: readonly Solid[], hit: Hit | undefined): Solid | undefined {
  if (hit === undefined) return undefined;
  const all = solids.filter((s) => s.entity === hit.entity_id);
  const { part, face } = hit;
  return (
    (part && all.find((s) => s.id === `${s.entity}/${part}`)) ||
    (face === "bottom" && all.find((s) => s.entity_type === "ceiling")) ||
    all[0]
  );
}

/** What was touched, as the finish orders need it: with the space that looks at that very place. */
export function pickedAt(
  plan: PlanDoc,
  hit: Hit | undefined,
  phase: Phase = "design",
): Picked | undefined {
  if (hit === undefined) return undefined;
  const { entity_id, face } = hit;
  const solid = solidAt(planSolids(plan, { phase }).solids, hit);
  if (solid === undefined) return undefined;
  const spaces = {
    wall: () => spacesAt(plan, { entity_id, ...(face ? { face } : {}), point: hit.point }, phase),
    floor: () => {
      const all = spacesOf(plan, phase);
      return all.some((s) => s.id === entity_id) ? [entity_id] : spacesOfFloor(all, solid);
    },
    other: () =>
      spacesOf(plan, phase)
        .filter((s) => s.ceilings.includes(entity_id) || s.id === entity_id)
        .map((s) => s.id),
  };
  const { entity_type } = solid;
  const seen = spaces[entity_type === "wall" || entity_type === "floor" ? entity_type : "other"]();
  const zone = entity_type === "floor" ? zoneAt(plan, hit.point)?.id : undefined;
  return {
    entity_id,
    entity_type,
    ...(face ? { face } : {}),
    spaces: seen,
    ...(zone === undefined ? {} : { zone }),
  };
}
