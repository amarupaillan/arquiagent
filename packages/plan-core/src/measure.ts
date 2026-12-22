import type { Wall } from "@arquiagent/ops-schema";

import type { Doc } from "./doc.ts";
import { sortedIds } from "./doc.ts";
import {
  add,
  convexDistance,
  cross,
  dist,
  equipmentPolygon,
  type Point,
  pointSegmentDistance,
  scale,
  sub,
  unit,
  wallLength,
  wallPolygon,
} from "./geometry.ts";
import { clearLengthsOf } from "./interior.ts";
import { resolveRef } from "./refs.ts";

/** Qué mide un número escrito en el croquis. Todas las distancias son libres (de cara a cara). */
export type MeasureTarget =
  | { kind: "room_side"; wall_id: string }
  | { kind: "between_walls"; wall_a: string; wall_b: string }
  | { kind: "outside_walls"; wall_a: string; wall_b: string }
  | { kind: "wall_length"; wall_id: string }
  | { kind: "wall_thickness"; wall_id: string }
  | { kind: "opening_width"; opening_id: string }
  | { kind: "opening_from_wall"; opening_id: string; wall_id: string }
  | { kind: "openings_gap"; opening_a: string; opening_b: string }
  /** `equipment_id` puede ser un equipo, un pilar, un ducto o una cenefa. */
  | { kind: "equipment_size"; equipment_id: string }
  | { kind: "equipment_from_wall"; equipment_id: string; wall_id: string }
  /** Cuánto se corrió algo ("corre la puerta 50 cm"): se compara con el plano anterior. */
  | { kind: "moved"; id: string }
  | { kind: "other" };

export type MeasureCheck =
  | { status: "ok"; actual: number }
  /** El plano no da esa medida. `actual` es la más cercana. */
  | { status: "mismatch"; actual: number }
  /** No se puede comprobar con el plano: se le muestra a la persona. */
  | { status: "unchecked" };

export const MEASURE_TOLERANCE_MM = 6;
const PARALLEL = 1e-3;

/**
 * Compara un número leído con lo que mide el plano de verdad. La IA dice qué mide cada número; la
 * cuenta la hace este código (CONTEXT.md, regla 3).
 */
export function checkMeasure(
  doc: Doc,
  target: MeasureTarget,
  mm: number,
  before?: Doc,
): MeasureCheck {
  const values = measure(doc, target, before).filter((value) => Number.isFinite(value));
  if (values.length === 0) return { status: "unchecked" };
  const actual = values.reduce((best, value) =>
    Math.abs(value - mm) < Math.abs(best - mm) ? value : best,
  );
  return Math.abs(actual - mm) <= MEASURE_TOLERANCE_MM
    ? { status: "ok", actual }
    : { status: "mismatch", actual };
}

/** Cota cuyo número escrito a mano no es lo que mide el plano. */
export interface WrongDimension {
  id: string;
  written: number;
  actual: number;
}

/** Las cotas dicen la verdad: un número puesto encima que no calza con el dibujo engaña en obra. */
export function wrongDimensions(doc: Doc): WrongDimension[] {
  const wrong: WrongDimension[] = [];
  for (const id of sortedIds(doc.dimensions)) {
    const dimension = doc.dimensions[id];
    if (dimension?.value_override === undefined) continue;
    const actual = dist(resolveRef(doc, dimension.from_ref), resolveRef(doc, dimension.to_ref));
    if (Math.abs(actual - dimension.value_override) > MEASURE_TOLERANCE_MM) {
      wrong.push({ id, written: dimension.value_override, actual });
    }
  }
  return wrong;
}

/** Valores posibles de una medida en el plano (un muro puede dar a dos recintos). Vacío: no aplica. */
export function measure(doc: Doc, target: MeasureTarget, before?: Doc): number[] {
  switch (target.kind) {
    case "room_side":
      return clearLengthsOf(doc, target.wall_id);
    case "between_walls":
      return axisGap(doc, target.wall_a, target.wall_b, -1);
    case "outside_walls":
      return axisGap(doc, target.wall_a, target.wall_b, 1);
    case "wall_length": {
      const wall = wallOf(doc, target.wall_id);
      return wall ? [wallLength(wall)] : [];
    }
    case "wall_thickness": {
      const wall = wallOf(doc, target.wall_id);
      return wall ? [wall.thickness] : [];
    }
    case "opening_width": {
      const opening = own(doc.openings, target.opening_id);
      return opening ? [opening.width] : [];
    }
    case "opening_from_wall": {
      const edges = openingEdges(doc, target.opening_id);
      const wall = wallOf(doc, target.wall_id);
      if (!edges || !wall) return [];
      const direction = unit(sub(wall.b, wall.a));
      return [
        Math.min(...edges.map((edge) => Math.abs(cross(direction, sub(edge, wall.a))))) -
          wall.thickness / 2,
      ];
    }
    case "openings_gap": {
      const first = openingEdges(doc, target.opening_a);
      const second = openingEdges(doc, target.opening_b);
      if (!first || !second) return [];
      return [Math.min(...first.flatMap((p) => second.map((q) => dist(p, q))))];
    }
    case "equipment_size": {
      return pieceSizes(doc, target.equipment_id);
    }
    case "equipment_from_wall": {
      const wall = wallOf(doc, target.wall_id);
      const outline = pieceOutline(doc, target.equipment_id);
      return outline && wall ? [convexDistance(outline, wallPolygon(wall))] : [];
    }
    case "moved":
      return before ? movedBy(before, doc, target.id) : [];
    case "other":
      return [];
  }
}

/** Lados de una pieza vista en planta. En una cenefa también cuenta cuánto baja. */
function pieceSizes(doc: Doc, id: string): number[] {
  const equipment = own(doc.equipment, id);
  if (equipment) return [equipment.footprint.w, equipment.footprint.d];
  const section = own(doc.elements, id)?.section;
  if (section) return section.kind === "rect" ? [section.w, section.d] : [section.diameter];
  const soffit = own(doc.soffits, id);
  if (!soffit) return [];
  const across = (k: "x" | "y"): number => {
    const values = soffit.polygon.map((point) => point[k]);
    return Math.max(...values) - Math.min(...values);
  };
  return [across("x"), across("y"), soffit.drop];
}

/** Contorno en planta. Un ducto redondo se mide por el cuadrado que lo encierra. */
function pieceOutline(doc: Doc, id: string): Point[] | undefined {
  const equipment = own(doc.equipment, id);
  if (equipment) return equipmentPolygon(equipment);
  const element = own(doc.elements, id);
  const [center, ...rest] = element?.path ?? [];
  // Lo que corre por un recorrido (viga, ducto tendido) no tiene un solo contorno; una cenefa con quiebres tampoco.
  if (element && center && rest.length === 0) {
    const { section } = element;
    const [w, d] =
      section.kind === "rect" ? [section.w, section.d] : [section.diameter, section.diameter];
    return equipmentPolygon({ position: center, footprint: { w, d }, rotation: 0 });
  }
  const polygon = own(doc.soffits, id)?.polygon;
  return polygon?.length === 4 ? polygon : undefined;
}

/** Distancia recorrida por un vano, un equipo o un muro entre dos versiones del plano. */
function movedBy(before: Doc, after: Doc, id: string): number[] {
  const opening = [openingEdges(before, id), openingEdges(after, id)] as const;
  if (opening[0] && opening[1]) {
    return [dist(opening[0][0], opening[1][0]), dist(opening[0][1], opening[1][1])];
  }
  const equipment = [own(before.equipment, id), own(after.equipment, id)] as const;
  if (equipment[0] && equipment[1]) return [dist(equipment[0].position, equipment[1].position)];
  const wall = [wallOf(before, id), wallOf(after, id)] as const;
  if (wall[0] && wall[1]) {
    const direction = unit(sub(wall[0].b, wall[0].a));
    // Un muro se corre de lado: el largo puede cambiar sin que eso sea un movimiento.
    return [Math.abs(cross(direction, sub(wall[1].a, wall[0].a)))];
  }
  return [];
}

/** Extremo de muro que quedó cerca de otro muro sin tocarlo: casi siempre es una esquina mal cerrada. */
export interface LooseEnd {
  wall_id: string;
  end: "a" | "b";
  near_wall_id: string;
  gap: number;
}

export function looseEnds(doc: Doc, maxGapMm = 400): LooseEnd[] {
  const found: LooseEnd[] = [];
  const ids = sortedIds(doc.walls);
  for (const id of ids) {
    const wall = doc.walls[id] as Wall;
    for (const end of ["a", "b"] as const) {
      let nearest: LooseEnd | undefined;
      for (const otherId of ids) {
        if (otherId === id) continue;
        const other = doc.walls[otherId] as Wall;
        const gap = pointSegmentDistance(wall[end], other.a, other.b);
        if (nearest === undefined || gap < nearest.gap) {
          nearest = { wall_id: id, end, near_wall_id: otherId, gap };
        }
      }
      if (nearest !== undefined && nearest.gap > 1 && nearest.gap <= maxGapMm) found.push(nearest);
    }
  }
  return found;
}

function own<T>(record: Record<string, T>, id: string): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined;
}

const wallOf = (doc: Doc, id: string): Wall | undefined => own(doc.walls, id);

function axisGap(doc: Doc, idA: string, idB: string, sign: 1 | -1): number[] {
  const a = wallOf(doc, idA);
  const b = wallOf(doc, idB);
  if (!a || !b || idA === idB) return [];
  const direction = unit(sub(a.b, a.a));
  if (Math.abs(cross(direction, unit(sub(b.b, b.a)))) > PARALLEL) return [];
  const axis = Math.abs(cross(direction, sub(b.a, a.a)));
  return [axis + (sign * (a.thickness + b.thickness)) / 2];
}

function openingEdges(doc: Doc, id: string): [Point, Point] | undefined {
  const opening = own(doc.openings, id);
  const wall = opening ? wallOf(doc, opening.wall_id) : undefined;
  if (!opening || !wall) return undefined;
  const direction = unit(sub(wall.b, wall.a));
  const start = add(wall.a, scale(direction, opening.offset));
  return [start, add(start, scale(direction, opening.width))];
}
