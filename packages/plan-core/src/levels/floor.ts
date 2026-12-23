import type { Equipment, FloorLevel } from "@arquiagent/ops-schema";

import { roomAt } from "../ceiling.ts";
import { type Doc, sortedIds } from "../doc.ts";
import {
  add,
  equipmentPolygon,
  type Point,
  pointInPolygon,
  rotateVec,
  signedArea,
} from "../geometry.ts";
import { interiorRooms, type InteriorRoom } from "../interior.ts";
import { isOverhead } from "../labels.ts";
import { type LevelPart, partHeight, partsOf } from "./shape.ts";

/** El piso bajo un punto. */
export interface FloorAt {
  /** Altura, mm. Incluye la del recinto. */
  z: number;
  /** Trozo de piso parejo o inclinado en que cae. Dos puntos con el mismo están en el mismo piso. */
  on: string;
}

export type FloorSampler = (p: Point) => FloorAt;

/** Las zonas, con la que manda primero: la más chica. */
export function levelsInOrder(doc: Doc): FloorLevel[] {
  const area = (level: FloorLevel): number => Math.abs(signedArea(level.polygon));
  return sortedIds(doc.floor_levels ?? {})
    .map((id) => doc.floor_levels?.[id] as FloorLevel)
    .sort((a, b) => area(a) - area(b));
}

const inPart = (part: LevelPart, p: Point): boolean =>
  part.region === undefined || pointInPolygon(p, part.region);

/** Altura del piso en cualquier parte del plano. */
export function floorSampler(
  doc: Doc,
  rooms: readonly InteriorRoom[] = interiorRooms(doc),
): FloorSampler {
  const levels = levelsInOrder(doc).map((level) => ({ level, parts: partsOf(doc, level) }));
  const spaces = sortedIds(doc.spaces).map((id) => doc.spaces[id]);
  const raised = spaces.some((space) => (space?.floor_z ?? 0) !== 0);
  return (p) => {
    const room = raised ? roomAt(rooms, p) : undefined;
    const space = room && spaces.find((item) => item && pointInPolygon(item.anchor, room.polygon));
    const base = space?.floor_z ?? 0;
    for (const { level, parts } of levels) {
      if (!pointInPolygon(p, level.polygon)) continue;
      const index = parts.findIndex((part) => inPart(part, p));
      const part = parts[index];
      if (part === undefined) continue;
      // Los dos lados de una canaleta son un mismo piso: se topan a la misma altura.
      const own = level.shape.kind === "fall" ? 0 : index;
      return { z: base + partHeight(part, p), on: `${level.id}/${own}` };
    }
    return { z: base, on: space?.id ?? "" };
  };
}

/** Menos que esto es una junta, no un desnivel. */
const STEP_MM = 10;
/** Lo que una pata puede asomarse sin perder apoyo. */
const INSET_MM = 20;
const GRID = 9;

/** ¿Se apoya en el piso? Una campana o una repisa mural pasan por encima de un desnivel. */
export const standsOnFloor = (equipment: Equipment): boolean =>
  (equipment.base_z ?? 0) <= 0 &&
  (equipment.mount ?? "floor") === "floor" &&
  equipment.build?.stand !== "wall" &&
  !isOverhead(equipment.label);

export interface Standing {
  /** El punto más alto del piso bajo el equipo: ahí se apoya. */
  z: number;
  /** El más bajo. */
  low: number;
  /** Queda parte en un piso y parte en otro. */
  across: boolean;
}

/** Cómo queda apoyado un equipo. */
export function standingOf(sample: FloorSampler, equipment: Equipment): Standing {
  const { footprint, position, rotation } = equipment;
  const half = (side: number): number => Math.max(0, side / 2 - INSET_MM);
  const steps = Array.from({ length: GRID }, (_, i) => (2 * i) / (GRID - 1) - 1);
  const seen = steps.flatMap((s) =>
    steps.map((t) =>
      sample(
        add(position, rotateVec({ x: s * half(footprint.w), y: t * half(footprint.d) }, rotation)),
      ),
    ),
  );
  const heights = seen.map((item) => item.z);
  const z = Math.max(...heights);
  const low = Math.min(...heights);
  return { z, low, across: new Set(seen.map((item) => item.on)).size > 1 && z - low > STEP_MM };
}

/** Equipos que quedaron parte arriba y parte abajo. */
export function acrossLevels(doc: Doc): string[] {
  if (doc.floor_levels === undefined) return [];
  const sample = floorSampler(doc);
  return sortedIds(doc.equipment).filter((id) => {
    const equipment = doc.equipment[id] as Equipment;
    if (equipment.state === "demolish" || !standsOnFloor(equipment)) return false;
    // Nada que revisar si no toca ninguna zona: es lo de casi siempre.
    return near(equipment, doc) && standingOf(sample, equipment).across;
  });
}

function near(equipment: Equipment, doc: Doc): boolean {
  const box = boxOf(equipmentPolygon(equipment));
  return Object.values(doc.floor_levels ?? {}).some((level) => {
    const other = boxOf(level.polygon);
    return box.x0 <= other.x1 && box.x1 >= other.x0 && box.y0 <= other.y1 && box.y1 >= other.y0;
  });
}

const boxOf = (points: readonly Point[]) => ({
  x0: Math.min(...points.map((p) => p.x)),
  x1: Math.max(...points.map((p) => p.x)),
  y0: Math.min(...points.map((p) => p.y)),
  y1: Math.max(...points.map((p) => p.y)),
});
