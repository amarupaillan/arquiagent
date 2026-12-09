import type { Ref } from "@arquiagent/ops-schema";

import type { Doc } from "./doc.ts";
import { hasId, sortedIds } from "./doc.ts";
import { fail } from "./errors.ts";
import type { Point } from "./geometry.ts";
import { add, scale, unit, sub } from "./geometry.ts";

/** Punto al que apunta una referencia. Lanza NOT_FOUND si el id no existe. */
export function resolveRef(doc: Doc, ref: Ref): Point {
  switch (ref.kind) {
    case "point":
      return { x: ref.at.x, y: ref.at.y };
    case "wall_end": {
      const wall = requireWall(doc, ref.wall_id);
      return { x: wall[ref.end].x, y: wall[ref.end].y };
    }
    case "opening_edge": {
      if (!hasId(doc.openings, ref.opening_id)) {
        throw fail("NOT_FOUND", `No existe el vano "${ref.opening_id}".`);
      }
      const opening = doc.openings[ref.opening_id];
      if (opening === undefined) throw fail("NOT_FOUND", `No existe el vano "${ref.opening_id}".`);
      const wall = requireWall(doc, opening.wall_id);
      const s = ref.edge === "start" ? opening.offset : opening.offset + opening.width;
      return add(wall.a, scale(unit(sub(wall.b, wall.a)), s));
    }
    case "equipment": {
      if (!hasId(doc.equipment, ref.equipment_id)) {
        throw fail("NOT_FOUND", `No existe el equipo "${ref.equipment_id}".`);
      }
      const equipment = doc.equipment[ref.equipment_id];
      if (equipment === undefined) {
        throw fail("NOT_FOUND", `No existe el equipo "${ref.equipment_id}".`);
      }
      return { x: equipment.position.x, y: equipment.position.y };
    }
  }
}

/** Ids de cotas que usan alguna referencia que cumple `predicate`. Ordenado. */
export function dimensionsReferencing(doc: Doc, predicate: (ref: Ref) => boolean): string[] {
  return sortedIds(doc.dimensions).filter((id) => {
    const dimension = doc.dimensions[id];
    return (
      dimension !== undefined && (predicate(dimension.from_ref) || predicate(dimension.to_ref))
    );
  });
}

export function requireWall(doc: Doc, id: string) {
  if (!hasId(doc.walls, id)) {
    throw fail("NOT_FOUND", `No existe el muro "${id}".`);
  }
  const wall = doc.walls[id];
  if (wall === undefined) throw fail("NOT_FOUND", `No existe el muro "${id}".`);
  return wall;
}

export function requireOpening(doc: Doc, id: string) {
  if (!hasId(doc.openings, id)) {
    throw fail("NOT_FOUND", `No existe el vano "${id}".`);
  }
  const opening = doc.openings[id];
  if (opening === undefined) throw fail("NOT_FOUND", `No existe el vano "${id}".`);
  return opening;
}

export function requireEquipment(doc: Doc, id: string) {
  if (!hasId(doc.equipment, id)) {
    throw fail("NOT_FOUND", `No existe el equipo "${id}".`);
  }
  const equipment = doc.equipment[id];
  if (equipment === undefined) throw fail("NOT_FOUND", `No existe el equipo "${id}".`);
  return equipment;
}
