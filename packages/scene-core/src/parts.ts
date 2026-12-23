import type { Surface } from "@arquiagent/ops-schema";
import { groupOf } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";

import type { Made } from "./component/apply.ts";
import { boundsOf, span } from "./component/shape.ts";
import { drawWall } from "./component/wall.ts";
import { drawEquipment } from "./equipment.ts";
import { ASSUMED } from "./make.ts";
import { drawOpening } from "./openings.ts";

/** A part of a piece as it is drawn now, in mm and in the frame of the piece. */
export interface PartInfo {
  readonly id: string;
  readonly group: string;
  /** null: it is not a flat part, so it cannot be a grid or a perforated sheet. */
  readonly surface: Surface["kind"] | null;
  readonly material: string | null;
  readonly hidden: boolean;
  /** The person added it: the generator does not bring it. */
  readonly added: boolean;
  readonly w: number;
  readonly d: number;
  readonly h: number;
  /** Lower edge, from the base of the piece. */
  readonly z: number;
}

/** What an equipment, a wall, a door or a window is made of, in order and with the hidden parts. */
export function pieceParts(plan: PlanDoc, id: string): PartInfo[] {
  return (madeOf(plan, id)?.parts ?? []).map((part) => {
    const { x, y, z } = part.room ?? boundsOf(part.solids.map((s) => s.shape));
    return {
      id: part.id,
      group: groupOf(part.id),
      surface: part.surface ?? null,
      material: part.material ?? null,
      hidden: part.hidden,
      added: part.added,
      w: round(span(x)),
      d: round(span(y)),
      h: round(span(z)),
      z: round(z[0]),
    };
  });
}

/** What was drawn in another way than asked, in short sentences for the person. */
export const drawnNotes = (plan: PlanDoc, id: string): string[] => [
  ...(madeOf(plan, id)?.notes ?? []),
];

function madeOf(plan: PlanDoc, id: string): Made | undefined {
  const equipment = Object.hasOwn(plan.equipment, id) ? plan.equipment[id] : undefined;
  if (equipment !== undefined) return drawEquipment(equipment).made;
  const wall = Object.hasOwn(plan.walls, id) ? plan.walls[id] : undefined;
  if (wall !== undefined) {
    return drawWall(wall, wall.height ?? plan.level.ceiling_h ?? ASSUMED.ceilingH);
  }
  const opening = Object.hasOwn(plan.openings, id) ? plan.openings[id] : undefined;
  if (opening === undefined) return undefined;
  return drawOpening(opening, plan.walls[opening.wall_id]?.thickness ?? 100);
}

const round = (mm: number): number => Math.round(mm * 10) / 10 + 0;
