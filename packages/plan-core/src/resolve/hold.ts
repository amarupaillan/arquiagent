import type { Pt } from "@arquiagent/ops-schema";

import type { Doc } from "../doc.ts";
import { cleanPt, dot, leftNormal, type Point, scale, sub, unit } from "../geometry.ts";
import { pieceCenter } from "./arrange.ts";
import { axesOf, bodyOf, own } from "./body.ts";
import { rangeOf } from "./neighbours.ts";
import { wallOf } from "./openings.ts";
import { servicesOf } from "./services.ts";

/** De dónde se toma una pieza para moverla a mano. */
export interface Hold {
  id: string;
  /** Centro: lo que `move_to` deja en su lugar. */
  at: Pt;
  /** Solo lo que guarda su giro. */
  rotation?: number;
  /** Hacia dónde puede correr, y cuánto sobresale la pieza del centro por ese lado. */
  sides: Array<{ dir: Pt; reach: number }>;
  /** Altura de su base sobre el piso, mm. */
  z: number;
  turns: boolean;
}

/** null: no es algo que se mueva con la mano (un recinto, el cielo, una nota). */
export function holdOf(doc: Doc, id: string): Hold | null {
  const at = pieceCenter(doc, id);
  if (at === undefined) return null;
  const both = (dir: Point, reach: number): Hold["sides"] => [
    { dir: cleanPt(dir), reach },
    { dir: cleanPt(scale(dir, -1)), reach },
  ];
  const wall = own(doc.walls, id);
  if (wall) {
    const normal = leftNormal(unit(sub(wall.b, wall.a)));
    return { id, at: cleanPt(at), sides: both(normal, wall.thickness / 2), z: 0, turns: false };
  }
  const opening = own(doc.openings, id);
  if (opening) {
    const host = wallOf(doc, opening);
    const sides = both(unit(sub(host.b, host.a)), opening.width / 2);
    return { id, at: cleanPt(at), sides, z: opening.sill ?? 0, turns: false };
  }
  const service = own(servicesOf(doc), id);
  if (service) {
    const z = service.host.on === "wall" ? (service.host.z ?? 0) : 0;
    return { id, at: cleanPt(at), sides: [], z, turns: service.run !== undefined };
  }
  const body = bodyOf(doc, id);
  if (body === undefined) return null;
  const sides = axesOf(body.rotation)
    .flatMap((axis) => [axis, scale(axis, -1)])
    .map((dir) => ({
      dir: cleanPt(dir),
      reach: rangeOf(body.outline, dir).high - dot(body.center, dir),
    }));
  const equipment = own(doc.equipment, id);
  return {
    id,
    at: cleanPt(at),
    ...(equipment ? { rotation: equipment.rotation } : {}),
    sides,
    z: equipment?.base_z ?? 0,
    turns: true,
  };
}
