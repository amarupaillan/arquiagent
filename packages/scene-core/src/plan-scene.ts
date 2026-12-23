import type { FloorZone } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";

import { wallMaterial } from "./component/wall.ts";
import { insidePolygon } from "./polygon.ts";
import { emptyScene, type Finish, type SceneDoc, targetParts } from "./scene.ts";
import { type SpaceInfo, spacesOf } from "./solids.ts";
import type { Vec2 } from "./types.ts";

/** Id of a space nobody has named: the walls around it. */
const UNNAMED = "room:";

/**
 * The finishes that the plan keeps, as the viewer, the render and the photo read them. A space without
 * a name goes by its walls, so its id changes when a wall is added or when somebody names it: its
 * finishes move on to the space that is there now.
 */
export function sceneOf(plan: PlanDoc, id = "plan"): SceneDoc {
  return { ...emptyScene(id), materials: livingFinishes(plan) };
}

function livingFinishes(plan: PlanDoc): Record<string, Finish> {
  const finishes: Record<string, Finish> = { ...partFinishes(plan), ...plan.finishes };
  for (const [target, moved] of movedTargets(plan)) {
    const finish = finishes[target];
    // What was chosen for the space as it is now goes first.
    if (finish !== undefined && !Object.hasOwn(finishes, moved)) finishes[moved] = finish;
    delete finishes[target];
  }
  return finishes;
}

/** The materials that were chosen part by part (`component`), under the same names as the finishes. */
export function partFinishes(plan: PlanDoc): Record<string, Finish> {
  const out: Record<string, Finish> = {};
  for (const { id, component } of [
    ...Object.values(plan.equipment),
    ...Object.values(plan.openings),
  ]) {
    if (component?.material !== undefined) out[id] = { material: component.material };
    for (const [part, { material, hidden }] of Object.entries(component?.parts ?? {})) {
      if (material !== undefined && !hidden) out[`${id}/${part}`] = { material };
    }
  }
  for (const { id, component } of Object.values(plan.walls)) {
    const material = wallMaterial(component);
    if (material !== undefined) out[id] = { material };
  }
  return out;
}

/** Targets of spaces whose id changed, with the target they have now. */
export function movedTargets(plan: PlanDoc): Map<string, string> {
  const out = new Map<string, string>();
  const unnamed = Object.keys(plan.finishes ?? {}).filter((key) => key.startsWith(UNNAMED));
  if (unnamed.length === 0) return out;
  const spaces = spacesOf(plan);
  for (const target of unnamed) {
    const { piece, slot } = targetParts(target);
    if (slot === undefined || spaces.some((space) => space.id === piece)) continue;
    const heir = heirOf(piece, spaces);
    if (heir !== undefined) out.set(target, `${heir.id}:${slot}`);
  }
  return out;
}

/** The space that shares most walls with the one that is gone: at least half of them. */
function heirOf(gone: string, spaces: readonly SpaceInfo[]): SpaceInfo | undefined {
  const walls = new Set(gone.slice(UNNAMED.length).split("-"));
  const shared = (space: SpaceInfo): number => space.walls.filter((w) => walls.has(w)).length;
  const [best] = [...spaces].sort((a, b) => shared(b) - shared(a));
  return best !== undefined && shared(best) * 2 >= walls.size ? best : undefined;
}

/** Areas of floor with a finish of their own, in the order they were made. */
export const zonesOf = (plan: Pick<PlanDoc, "zones">): FloorZone[] =>
  Object.values(plan.zones ?? {}).sort((a, b) => numberOf(a.id) - numberOf(b.id));
const numberOf = (id: string): number => Number(/\d+$/.exec(id)?.[0] ?? 0);

/** The area of floor that is seen at a point: the last one made is on top. */
export const zoneAt = (plan: Pick<PlanDoc, "zones">, point: Vec2): FloorZone | undefined =>
  zonesOf(plan).findLast((zone) => insidePolygon(point, zone.polygon));
